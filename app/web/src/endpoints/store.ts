import { createHash, randomBytes } from 'node:crypto';
import type { Endpoint, PayloadRequest } from 'payload';
import type { Order, StoreSetting } from '../payload-types.ts';
import { body, guard, jsonRes, mutationOriginGuard } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { checkBookingToken } from '../lib/booking-token.ts';
import { cairoDay } from '../lib/metrics.ts';
import { customerOrderEmail, leadsNotifyList, orderAlertEmail, sendMail, sendTeamMail } from '../lib/notify-email.ts';
import { claimToken, trackPath } from '../lib/customer.ts';
import { currentCustomer, emailBudget } from './customer.ts';
import { clientIp, rateLimit } from '../lib/ratelimit.ts';
import { previewLocked, SITE_URL } from '../lib/server.ts';
import { protectedAdminOrigin, publicMarketingOnly } from '../lib/deployment.ts';
import { GOVERNORATES, itemSummary, priceOrder, storeCatalogFrom, storeRulesFrom, storeVisible, validateOrder } from '../lib/store.ts';
import { sendOrderAlert } from '../lib/whatsapp.ts';
import { ORDER_PUBLIC_SELECT, PRIVACY_FLAGS_SELECT, RETURNS_FLAGS_SELECT, STORE_CATALOG_SELECT, STORE_SERVER_SELECT } from '../lib/public-select.ts';
import { combineAlerts, orderTelegramText, sendTelegram } from '../lib/telegram.ts';
import { csvCell } from './final-release.ts';

const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const orderCode = () => `ORD-${new Date().getUTCFullYear()}-${Array.from(randomBytes(6), (b) => B32[b % 32]).join('')}`;
const noStore = { 'cache-control': 'no-store' };
const adminOrigin = () => (publicMarketingOnly() && protectedAdminOrigin()) || SITE_URL;
/** Same abuse limits as bookings: a generous per-network ceiling and a per-customer limit on the mobile. */
export const ORDER_IP_LIMIT = 30;
export const ORDER_PHONE_LIMIT = 3;
export const ORDER_MAX_BYTES = 8 * 1024;

/** Everything the order needs, read fresh from the database (never from the public cache). */
export async function storeState(req: PayloadRequest) {
  const [store, privacy, returns, controllers] = await Promise.all([
    // R10 (A2): each read names its fields (lib/public-select.ts)
    req.payload.findGlobal({ slug: 'store-settings', select: STORE_SERVER_SELECT, overrideAccess: true, depth: 0 }).catch(() => null),
    req.payload.findGlobal({ slug: 'privacy-policy', select: PRIVACY_FLAGS_SELECT, overrideAccess: true, depth: 0 }).catch(() => null),
    req.payload.findGlobal({ slug: 'returns-policy', select: RETURNS_FLAGS_SELECT, overrideAccess: true, depth: 0 }).catch(() => null),
    req.payload.find({ collection: 'catalog-controllers', select: STORE_CATALOG_SELECT, draft: false, overrideAccess: true, depth: 0, limit: 20, pagination: false, req }).then((r) => r.docs).catch(() => []),
  ]);
  const rules = storeRulesFrom(store);
  const out = {
    store,
    rules,
    catalog: storeCatalogFrom(controllers),
    visible: storeVisible({ open: rules.open, privacyApproved: privacy?.approved === true, ordersPrivacyApproved: privacy?.ordersApproved === true, returnsApproved: returns?.approved === true }),
  };
  // R6: customer accounts also need the privacy «الحسابات» part approved
  return { ...out, accounts: out.visible && privacy?.accountsApproved === true };
}

export const storeEndpoints: Endpoint[] = [
  // ---------------- Public: an order (shown only when the store is open and both texts are approved) ----------------
  {
    path: '/order',
    method: 'post',
    handler: async (req) => {
      if (previewLocked()) return jsonRes(404, { code: 'STORE_CLOSED' });
      const state = await storeState(req);
      if (!state.visible) return jsonRes(404, { code: 'STORE_CLOSED' });
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      if (Number(req.headers.get('content-length') ?? '0') > ORDER_MAX_BYTES) return jsonRes(413, { code: 'TOO_LARGE' });
      const rl = await rateLimit(`order-ip:${clientIp(req.headers)}`, ORDER_IP_LIMIT, 60 * 60_000);
      if (!rl.allowed) return Response.json({ code: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec }, { status: 429, headers: { 'retry-after': String(rl.retryAfterSec), ...noStore } });
      const b = await body(req);
      // honeypot and too-fast submissions: answered like a success, nothing is stored or sent
      if (typeof b.website === 'string' && b.website.length > 0) return jsonRes(202, { code: 'ORD-ACCEPTED' });
      const timing = checkBookingToken(b.t);
      if (timing === 'TOO_FAST') return jsonRes(202, { code: 'ORD-ACCEPTED' });
      if (timing !== 'OK') return jsonRes(422, { code: 'FORM_EXPIRED' });
      const v = validateOrder(b, state.rules);
      if (!v.ok) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: v.errors });
      const i = v.value;
      const existing = await req.payload.find({ collection: 'orders', where: { idempotencyKey: { equals: i.idempotencyKey } }, select: ORDER_PUBLIC_SELECT, overrideAccess: true, depth: 0, limit: 1, req });
      if (existing.docs[0]) return jsonRes(200, receipt(existing.docs[0], state.store, true));
      // the price is the server's: the client's prices and totals are ignored
      const priced = priceOrder(i.lines, i.governorate, state.catalog, state.rules);
      if (!priced.ok) return jsonRes(409, { code: 'UNAVAILABLE', models: priced.models });
      const pl = await rateLimit(`order-phone:${createHash('sha256').update(i.phone).digest('hex').slice(0, 32)}`, ORDER_PHONE_LIMIT, 24 * 60 * 60_000);
      if (!pl.allowed) return Response.json({ code: 'PHONE_LIMITED', retryAfterSec: pl.retryAfterSec }, { status: 429, headers: { 'retry-after': String(pl.retryAfterSec), ...noStore } });
      const code = orderCode();
      const customer = await currentCustomer(req).catch(() => null);
      let created: Order;
      try {
        created = await req.payload.create({
          collection: 'orders',
          overrideAccess: true,
          req,
          context: { system: true },
          data: {
            code, name: i.name, phone: i.phone, email: i.email, governorate: i.governorate, area: i.area, address: i.address, note: i.note,
            items: priced.value.items.map((x) => ({ kind: 'controller' as const, ...x })), subtotalEgp: priced.value.subtotalEgp, deliveryEgp: priced.value.deliveryEgp, totalEgp: priced.value.totalEgp,
            payment: i.payment, status: 'NEW', paymentStatus: 'PENDING', locale: i.locale, consentAt: new Date().toISOString(), idempotencyKey: i.idempotencyKey,
            // R10: an online order is always a customer's website order on the customer list (the Orders hook derives these too)
            customerType: 'customer', priceTier: 'b2c', source: 'website', discountEgp: 0, discountStatus: 'none',
            ...(customer ? { customer: customer.id } : {}),
          },
        });
      } catch (e) {
        const again = await req.payload.find({ collection: 'orders', where: { idempotencyKey: { equals: i.idempotencyKey } }, select: ORDER_PUBLIC_SELECT, overrideAccess: true, depth: 0, limit: 1, req });
        if (again.docs[0]) return jsonRes(200, receipt(again.docs[0], state.store, true));
        throw e;
      }
      await auditRow(req, 'order.created', 'order', created.id, undefined, { code, totalEgp: priced.value.totalEgp, payment: i.payment });
      // Alerts after the order is saved; a missing or failed alert never fails the order.
      const gov = GOVERNORATES.find((g) => g.value === i.governorate)?.ar ?? i.governorate;
      const link = `${adminOrigin()}/admin/collections/orders/${encodeURIComponent(String(created.id))}`;
      // R5.1: Telegram + team e-mail (+ the dormant WhatsApp) in parallel; the order keeps one combined status.
      const alertStatus = combineAlerts(
        ...(await Promise.all([
          state.store?.alertOn === false ? ('NOT_CONFIGURED' as const) : sendOrderAlert(state.store?.alertPhone, { code, items: priced.value.items, totalEgp: priced.value.totalEgp, phone: i.phone, governorate: gov, adminUrl: link }).catch(() => 'FAILED' as const),
          sendTelegram(orderTelegramText({ code, items: priced.value.items, totalEgp: priced.value.totalEgp, phone: i.phone, governorate: gov, payment: i.payment }), link).catch(() => 'FAILED' as const),
          sendTeamMail(orderAlertEmail({ code, id: created.id, summary: itemSummary(priced.value.items), totalEgp: priced.value.totalEgp, phone: i.phone, governorate: gov }, adminOrigin()), `otonom-order-${code}`)
            .then(async (r) => { if (r !== 'NOT_CONFIGURED') await emailBudget('alert', leadsNotifyList().length); return r; })
            .catch(() => 'FAILED' as const),
        ])),
      );
      // R6: the customer's own confirmation, only when they typed an e-mail (within the daily e-mail budget)
      if (i.email && (await emailBudget('customer'))) {
        await sendMail({ to: i.email, idempotencyKey: `otonom-order-customer-${code}`, ...customerOrderEmail({ code, summary: itemSummary(priced.value.items, i.locale), totalEgp: priced.value.totalEgp, trackUrl: `${SITE_URL}${trackPath(i.locale, code)}` }, i.locale) }, i.email).catch(() => undefined);
      }
      await req.payload.update({ collection: 'orders', id: created.id, data: { alertStatus }, overrideAccess: true, req, context: { system: true } }).catch(() => undefined);
      return jsonRes(201, receipt({ ...created, alertStatus }, state.store, false));
    },
  },
  // ---------------- Staff (OWNER): order export, same rules as the bookings CSV ----------------
  {
    path: '/orders-export',
    method: 'get',
    handler: async (req) => {
      const g = guard(req, 'leads.export');
      if (g) return g;
      const r = await req.payload.find({ collection: 'orders', overrideAccess: true, depth: 0, limit: 5000, pagination: false, sort: '-createdAt', req });
      // R10 (D5): type, price list, source, the contractor's company and the discount columns
      const ids = [...new Set(r.docs.map((d) => (typeof d.contractor === 'object' ? d.contractor?.id : d.contractor)).filter((v): v is number => typeof v === 'number'))];
      const companies = new Map((ids.length ? (await req.payload.find({ collection: 'contractors', where: { id: { in: ids } }, overrideAccess: true, depth: 0, limit: ids.length, pagination: false, req, select: { companyName: true } })).docs : []).map((c) => [c.id, c.companyName]));
      const head = ['code', 'createdAt', 'status', 'paymentStatus', 'payment', 'customerType', 'priceTier', 'source', 'contractorCompany', 'name', 'phone', 'email', 'governorate', 'area', 'address', 'items', 'subtotalEgp', 'discountEgp', 'discountStatus', 'deliveryEgp', 'totalEgp', 'note'];
      const rows = r.docs.map((d) => [
        d.code, d.createdAt, d.status, d.paymentStatus, d.payment, d.customerType, d.priceTier, d.source,
        companies.get((typeof d.contractor === 'object' ? d.contractor?.id : d.contractor) as number) ?? '',
        d.name, d.phone, d.email, d.governorate, d.area, d.address, itemSummary(d.items ?? [], 'en'), d.subtotalEgp, d.discountEgp ?? 0, d.discountStatus, d.deliveryEgp, d.totalEgp, d.note,
      ]);
      await auditRow(req, 'order.export', 'order', 'all', undefined, { rows: rows.length });
      const csv = '﻿' + [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
      return new Response(csv, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="otonom-orders-${cairoDay()}.csv"`, ...noStore } });
    },
  },
];

/** What the customer gets back: the code, the server's totals, and the wallet details for the chosen method. */
function receipt(o: Pick<Order, 'id' | 'code' | 'items' | 'subtotalEgp' | 'deliveryEgp' | 'totalEgp' | 'payment' | 'locale'> & Partial<Order>, store: Pick<StoreSetting, 'vodafoneNumber' | 'instapayHandle'> | null, replay: boolean) {
  // R6: the signed «تابع طلبك» link and, on a fresh order, the claim that lets this browser save it to an account
  const r6 = { trackUrl: trackPath(o.locale ?? 'ar', o.code), ...(replay ? {} : { claim: claimToken(o.id) }) };
  const pay = o.payment === 'vodafone_cash' ? { vodafoneNumber: store?.vodafoneNumber || null } : o.payment === 'instapay' ? { instapayHandle: store?.instapayHandle || null } : {};
  return {
    code: o.code,
    // R10: an online order has controller lines only; a package line (a team order) carries its package instead
    items: (o.items ?? []).map((x) => (x.kind === 'package' ? { model: null, packageId: x.packageId ?? null, qty: x.qty, unitEgp: x.unitEgp, lineEgp: x.lineEgp } : { model: x.model, qty: x.qty, unitEgp: x.unitEgp, lineEgp: x.lineEgp })),
    subtotalEgp: o.subtotalEgp, deliveryEgp: o.deliveryEgp, totalEgp: o.totalEgp, payment: o.payment, ...pay,
    ...r6,
    ...(replay ? { replay: true } : {}),
  };
}
