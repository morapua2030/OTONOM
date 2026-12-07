import { commitTransaction, initTransaction, killTransaction, ValidationError, type Endpoint, type PayloadRequest } from 'payload';
import { can } from '@otonom/domain';
import type { Contractor, Order } from '../payload-types.ts';
import { body, guard, jsonRes, mfaOk } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { checkDiscount, deliveryFee, OrderRuleError, priceLines, tierOf, unitTable, validateStaffOrder, type PricedLine } from '../lib/order-pricing.ts';
import { loadOrderPricing } from '../lib/order-pricing-db.ts';
import { PAYMENT_METHODS, storeRulesFrom } from '../lib/store.ts';
import { orderCode } from './store.ts';

/**
 * R10 (D2 / D4): orders the team takes by phone, WhatsApp or a visit, and the owner's decision on an extra discount.
 *
 * - GET  /api/staff-orders/options  (leads.write): the unit prices of both lists, the enabled payment methods, the
 *   delivery fees and the active contractors, for the «طلبية جديدة» form. Staff only: it carries contractor prices.
 * - POST /api/staff-orders          (leads.write): validates, prices on the server (the form's numbers are never read),
 *   adds a new contractor in the same transaction when asked, and creates a normal order: the same ORD-YYYY-XXXXXX
 *   code, status NEW, payment PENDING, `createdBy` = the staff user, no consent, and NO Telegram / e-mail / WhatsApp alert.
 * - POST /api/orders/:id/discount   (OWNER, `leads.export`): { decision: 'approve' | 'reject' } on a pending discount.
 */
const MAX_BYTES = 16 * 1024;
type Body = Record<string, unknown>;
const ownerOf = (req: PayloadRequest) => !!req.user && mfaOk(req.user as Parameters<typeof mfaOk>[0]) && can((req.user as { role?: string }).role, 'leads.export');
const adminUrl = (id: string | number) => `/admin/collections/orders/${encodeURIComponent(String(id))}`;

async function storeRules(req: PayloadRequest) {
  return storeRulesFrom(await req.payload.findGlobal({ slug: 'store-settings', overrideAccess: true, depth: 0, req }).catch(() => null));
}

export const staffOrderEndpoints: Endpoint[] = [
  {
    path: '/staff-orders/options',
    method: 'get',
    handler: async (req) => {
      const g = guard(req, 'leads.write');
      if (g) return g;
      const [pricing, rules, contractors] = [
        await loadOrderPricing(req),
        await storeRules(req),
        await req.payload
          .find({ collection: 'contractors', where: { active: { not_equals: false } }, overrideAccess: true, depth: 0, limit: 1000, pagination: false, sort: 'companyName', req, select: { companyName: true, contactName: true, mobile: true, type: true } })
          .then((r) => r.docs as Array<Pick<Contractor, 'id' | 'companyName' | 'contactName' | 'mobile' | 'type'>>),
      ];
      return jsonRes(200, {
        units: unitTable(pricing),
        methods: PAYMENT_METHODS.filter((m) => rules.methods[m.value]).map((m) => m.value),
        delivery: { free: rules.freeDelivery, fees: rules.fees },
        contractors: contractors.map((c) => ({ id: c.id, companyName: c.companyName, contactName: c.contactName ?? null, mobile: c.mobile, type: c.type })),
        owner: ownerOf(req),
      });
    },
  },
  {
    path: '/staff-orders',
    method: 'post',
    handler: async (req) => {
      const g = guard(req, 'leads.write');
      if (g) return g;
      if (Number(req.headers.get('content-length') ?? '0') > MAX_BYTES) return jsonRes(413, { code: 'TOO_LARGE' });
      const b: Body = await body(req);
      const rules = await storeRules(req);
      // a contractor picked from the list fills the customer's name and mobile when they are left empty
      const pickedId = b.customerType === 'contractor' && !b.newContractor && /^\d{1,12}$/.test(String(b.contractor ?? '')) ? String(b.contractor) : null;
      const picked = pickedId ? await req.payload.findByID({ collection: 'contractors', id: pickedId, overrideAccess: true, depth: 0, req }).catch(() => null) : null;
      const nc = b.newContractor && typeof b.newContractor === 'object' ? (b.newContractor as Body) : null;
      const defaults = picked ? { name: picked.contactName || picked.companyName, phone: picked.mobile } : nc ? { name: String(nc.contactName ?? '') || String(nc.companyName ?? ''), phone: String(nc.mobile ?? '') } : null;
      const v = validateStaffOrder(b, rules, defaults);
      if (!v.ok) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: v.errors });
      const i = v.value;
      if (i.contractorId && !picked) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { contractor: 'NOT_FOUND' } });
      if (picked && picked.active === false) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { contractor: 'INACTIVE' } });
      if (i.idempotencyKey) {
        const again = await req.payload.find({ collection: 'orders', where: { idempotencyKey: { equals: i.idempotencyKey } }, overrideAccess: true, depth: 0, limit: 1, req });
        if (again.docs[0]) return jsonRes(200, { id: again.docs[0].id, code: again.docs[0].code, url: adminUrl(again.docs[0].id), replay: true });
      }
      if (i.newContractor) {
        const taken = await req.payload.find({ collection: 'contractors', where: { mobile: { equals: i.newContractor.mobile } }, overrideAccess: true, depth: 0, limit: 1, req });
        if (taken.docs[0]) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { contractorMobile: 'TAKEN' }, contractorId: taken.docs[0].id });
      }
      // the price is the server's: the list and the package compositions of this moment
      let items: PricedLine[];
      try {
        items = priceLines(i.lines, await loadOrderPricing(req), tierOf(i.customerType));
      } catch (e) {
        if (e instanceof OrderRuleError) return jsonRes(409, { code: 'LINE_UNPRICED', fieldErrors: { lines: 'LINE_UNPRICED' } });
        throw e;
      }
      const subtotal = items.reduce((s, l) => s + l.lineEgp, 0);
      const discount = checkDiscount(i.extraDiscountEgp, i.discountReason, subtotal);
      if (!discount.ok) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { [discount.path]: discount.code } });
      const userId = String(req.user!.id);
      const ownTransaction = await initTransaction(req);
      let created: Order;
      try {
        let contractorId: string | number | null = i.customerType === 'contractor' ? (picked?.id ?? null) : null;
        if (i.customerType === 'contractor' && i.newContractor) {
          const c = await req.payload.create({
            collection: 'contractors', overrideAccess: true, req, context: { staffOrder: true },
            // the four inline fields only: the order's delivery address is the site, not necessarily the company's
            data: { ...i.newContractor, active: true, createdBy: userId },
          });
          contractorId = c.id; // the Contractors hook logs «contractor.create»
        }
        created = await req.payload.create({
          collection: 'orders',
          overrideAccess: true,
          req,
          context: { staffOrder: true },
          data: {
            code: orderCode(), customerType: i.customerType, priceTier: tierOf(i.customerType), source: i.source, contractor: contractorId as number | null, createdBy: userId,
            name: i.name, phone: i.phone, email: i.email, governorate: i.governorate, area: i.area, address: i.address, note: i.note,
            items,
            // totals and the discount state are recomputed by the Orders hook from these server prices (delivery as online)
            subtotalEgp: subtotal, discountEgp: 0, discountStatus: 'none', deliveryEgp: deliveryFee(i.governorate, rules), totalEgp: subtotal,
            extraDiscountEgp: discount.amount, discountReason: discount.reason, quoteValidDays: i.quoteValidDays,
            payment: i.payment, status: 'NEW', paymentStatus: 'PENDING', locale: i.locale,
            ...(i.idempotencyKey ? { idempotencyKey: i.idempotencyKey } : {}),
          },
        });
        await auditRow(req, 'order.created', 'order', created.id, undefined, { code: created.code, totalEgp: created.totalEgp, payment: created.payment, source: created.source, customerType: created.customerType, by: userId });
        if (ownTransaction) await commitTransaction(req);
      } catch (e) {
        if (ownTransaction) await killTransaction(req);
        if (e instanceof ValidationError) return jsonRes(422, { code: 'VALIDATION_FAILED', errors: (e.data as { errors?: unknown })?.errors ?? [] });
        throw e;
      }
      // no alert of any kind: the team made this order itself (online orders keep theirs in /api/order)
      return jsonRes(201, { id: created.id, code: created.code, url: adminUrl(created.id), totalEgp: created.totalEgp, discountStatus: created.discountStatus });
    },
  },
];

/** D4: the owner approves or rejects a pending extra discount (collection endpoint: POST /api/orders/:id/discount). */
export const orderDiscountEndpoint: Omit<Endpoint, 'root'> = {
  path: '/:id/discount',
  method: 'post',
  handler: async (req) => {
    const g = guard(req, 'leads.export');
    if (g) return g;
    const id = String((req.routeParams as Record<string, unknown> | undefined)?.id ?? '');
    if (!/^\d{1,12}$/.test(id)) return jsonRes(404, { code: 'NOT_FOUND' });
    const b = await body(req);
    const decision = b.decision === 'approve' || b.decision === 'reject' ? b.decision : null;
    if (!decision) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { decision: 'INVALID' } });
    const o = await req.payload.findByID({ collection: 'orders', id, overrideAccess: true, depth: 0, req }).catch(() => null);
    if (!o) return jsonRes(404, { code: 'NOT_FOUND' });
    if (o.discountStatus !== 'pending') return jsonRes(409, { code: 'NOT_PENDING', discountStatus: o.discountStatus });
    try {
      // the Orders hook applies the decision (who and when), recomputes the total and logs it
      const u = await req.payload.update({ collection: 'orders', id, data: {}, overrideAccess: true, req, context: { discountDecision: decision } });
      return jsonRes(200, { id: u.id, code: u.code, discountStatus: u.discountStatus, discountEgp: u.discountEgp, totalEgp: u.totalEgp });
    } catch (e) {
      if (e instanceof ValidationError) return jsonRes(409, { code: 'NOT_PENDING' });
      throw e;
    }
  },
};
