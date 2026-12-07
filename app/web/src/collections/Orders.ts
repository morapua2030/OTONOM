import { ValidationError, type CollectionAfterChangeHook, type CollectionBeforeChangeHook, type CollectionConfig, type FieldAccess, type PayloadRequest } from 'payload';
import { can } from '@otonom/domain';
import { OrderRuleError, planOrderCreate, planOrderUpdate, relationId, tierChanges, typeSwitchAllowed, type Actor, type OrderState } from '../lib/order-pricing.ts';
import { loadOrderPricing } from '../lib/order-pricing-db.ts';
import { orderDiscountEndpoint } from '../endpoints/staff-orders.ts';
import { exposeDomainErrorCodes } from '../lib/errors.ts';
import { mfaOk, nobody, perm } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { ALERT_STATUSES, GOVERNORATES, ORDER_LIMITS, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '../lib/store.ts';
import { CUSTOMER_TYPES, DISCOUNT_STATUSES, ORDER_SOURCES, PRICE_TIERS } from '../lib/order-vocab.ts';
import { SMART_HOME_PACKAGE_IDS } from '../lib/smart-home-packages.ts';
import { PRODUCT_MODELS } from '../lib/products.ts';
import { failAfterChangeForTests } from '../lib/test-failures.ts';
import { stampStatus } from '../lib/customer.ts';
import { LEAD_FIELDS, LOCALE_COPY, MODEL_COPY, optionsOf, ORDER_F as F, ORDER_RULE_COPY, PAGE, pick } from '../admin-ui/copy.ts';

type StaffUser = NonNullable<Parameters<typeof mfaOk>[0]>;
const ownerField: FieldAccess = ({ req }) => !!req.user && mfaOk(req.user as StaffUser) && can((req.user as StaffUser).role, 'leads.export');
const noClientWrite: FieldAccess = () => false;
const opts = (list: ReadonlyArray<{ value: string; ar: string; en: string }>) => list.map((s) => ({ value: s.value, label: { ar: s.ar, en: s.en } }));
// R10 (D3): the type and the contractor are editable only while the order is NEW or CONFIRMED (read-only after that)
const typeOpen: FieldAccess = ({ req, doc }) => !!req.user && typeSwitchAllowed((doc as { status?: string } | undefined)?.status);

const actorOf = (req: PayloadRequest): Actor | null => {
  const u = req.user as (StaffUser & { role?: string }) | null | undefined;
  return u ? { id: String(u.id), owner: mfaOk(u) && can(u.role, 'leads.export') } : null;
};
/** A refused change becomes a field error in the admin language (the code stays in the server log). */
const ruleError = (req: PayloadRequest, e: OrderRuleError) =>
  new ValidationError({ collection: 'orders', errors: [{ path: e.path, message: pick(ORDER_RULE_COPY[e.code], req.i18n?.language) }], req }, req.t);

/**
 * R10 (D1/D3/D4): the money and the type of an order, on every save. Form values for prices, totals, tier and the
 * discount state are ignored: create takes the server's line prices (the online order or the staff endpoint);
 * an update keeps the stored lines, or prices them again on the new list when the type changes (D3).
 */
const pricingBeforeChange: CollectionBeforeChangeHook = async ({ data, originalDoc, req, operation, context }) => {
  if (!data) return data;
  const now = new Date().toISOString();
  try {
    if (operation === 'create') {
      if (Array.isArray(data.items)) data.items = (data.items as Array<Record<string, unknown>>).map((l) => ({ ...l, kind: l.kind === 'package' ? 'package' : 'controller', lineEgp: Number(l.unitEgp) * Number(l.qty) }));
      Object.assign(data, planOrderCreate({ incoming: data, actor: actorOf(req), now }).data);
      return data;
    }
    const prev = (originalDoc ?? {}) as OrderState;
    const decision = context?.discountDecision === 'approve' || context?.discountDecision === 'reject' ? context.discountDecision : null;
    const pricing = tierChanges(prev, data as Partial<OrderState>) ? await loadOrderPricing(req) : null;
    Object.assign(data, planOrderUpdate({ prev, incoming: data as Partial<OrderState>, actor: actorOf(req) ?? { id: 'system', owner: false }, now, pricing, decision }).data);
    return data;
  } catch (e) {
    if (e instanceof OrderRuleError) throw ruleError(req, e);
    throw e;
  }
};

/** R10 (C): a contractor's order count and last order date, kept inside the order's own transaction. */
async function refreshContractorCounters(req: PayloadRequest, id: string) {
  const where = { contractor: { equals: id } };
  const count = await req.payload.count({ collection: 'orders', where, overrideAccess: true, req });
  const last = await req.payload.find({ collection: 'orders', where, sort: '-createdAt', limit: 1, depth: 0, overrideAccess: true, req, select: { createdAt: true } });
  await req.payload.update({
    collection: 'contractors', where: { id: { equals: id } }, overrideAccess: true, req, depth: 0, context: { system: true, orderCounters: true },
    data: { ordersCount: count.totalDocs, lastOrderAt: last.docs[0]?.createdAt ?? null },
  });
}

/** R10: the contractor counters, and the log of a type switch (D3) and of every discount step (D4; amounts and states
 * only: the free-text reason stays on the order, out of the append-only trail). */
const pricingAfterChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req, operation }) => {
  const before = operation === 'create' ? null : relationId(previousDoc?.contractor);
  const after = relationId(doc.contractor);
  for (const id of new Set([before, after])) if (id && (operation === 'create' || before !== after)) await refreshContractorCounters(req, id);
  const typeOf = (d: typeof doc) => ({ customerType: d?.customerType ?? 'customer', priceTier: d?.priceTier ?? 'b2c', contractor: relationId(d?.contractor), subtotalEgp: d?.subtotalEgp, totalEgp: d?.totalEgp });
  const discountOf = (d: typeof doc) => ({ amount: d?.extraDiscountEgp ?? 0, status: d?.discountStatus ?? 'none', approvedEgp: d?.discountEgp ?? 0, totalEgp: d?.totalEgp });
  if (operation === 'create') {
    if ((doc.discountStatus ?? 'none') !== 'none') await auditRow(req, 'order.discount', 'order', doc.id, undefined, discountOf(doc));
    return doc;
  }
  const t0 = typeOf(previousDoc);
  const t1 = typeOf(doc);
  if (t0.customerType !== t1.customerType || t0.priceTier !== t1.priceTier || t0.contractor !== t1.contractor) await auditRow(req, 'order.type', 'order', doc.id, t0, t1);
  const d0 = discountOf(previousDoc);
  const d1 = discountOf(doc);
  if (d0.amount !== d1.amount || d0.status !== d1.status) await auditRow(req, 'order.discount', 'order', doc.id, d0, { ...d1, decidedBy: doc.discountDecidedBy ?? null });
  return doc;
};

/**
 * R5 store orders (owner 2026-11-29). Created only by POST /api/order (server-side prices, consent required) and, from
 * R10, by POST /api/staff-orders (the team's «طلبية جديدة», no consent, no alert), never by the REST API. The team works
 * an order like a booking: status, payment status (who/when recorded, audited) and append-only notes. Personal fields
 * can only be corrected by the OWNER; items and totals are never edited (R10: the hooks reprice on a type switch, D3).
 */
export const Orders: CollectionConfig = {
  slug: 'orders',
  labels: { singular: PAGE.order.name, plural: PAGE.orders.name },
  admin: {
    group: false,
    useAsTitle: 'code',
    description: PAGE.orders.line,
    // R10 (D5): «النوع» (a «مقاول» chip) and «المصدر» columns; «طلبية جديدة» above the list
    defaultColumns: ['code', 'customerType', 'name', 'phone', 'totalEgp', 'status', 'source', 'paymentStatus', 'createdAt'],
    listSearchableFields: ['code', 'name', 'phone'],
    components: { beforeListTable: ['/admin-ui/orders/NewOrderButton#NewOrderButton', '/admin-ui/leads/QuickFilters#OrderQuickFilters'] },
  },
  versions: { maxPerDoc: 100 },
  endpoints: [orderDiscountEndpoint],
  access: {
    read: perm('leads.read'),
    readVersions: perm('leads.read'),
    create: nobody,
    update: perm('leads.write'),
    delete: perm('leads.export'),
  },
  fields: [
    { name: 'code', label: F.code.label, type: 'text', required: true, unique: true, index: true, access: { update: noClientWrite }, admin: { readOnly: true } },
    // R10 (D1): who the order is for, which price list it uses, where it came from. Defaults keep every older order a
    // website order from a customer on the customer list. The hooks derive the tier and reprice; form values are ignored.
    {
      type: 'collapsible',
      label: { ar: 'النوع والمصدر', en: 'Type and source' },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'customerType', label: { ar: 'النوع', en: 'Type' }, type: 'select', required: true, defaultValue: 'customer', options: opts(CUSTOMER_TYPES), access: { update: typeOpen }, admin: { width: '33%', components: { Cell: '/admin-ui/orders/cells#OrderTypeCell' } } },
            { name: 'priceTier', label: { ar: 'قايمة الأسعار', en: 'Price list' }, type: 'select', required: true, defaultValue: 'b2c', options: opts(PRICE_TIERS), access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, width: '33%' } },
            { name: 'source', label: { ar: 'المصدر', en: 'Source' }, type: 'select', required: true, defaultValue: 'website', options: opts(ORDER_SOURCES), admin: { width: '33%' } },
          ],
        },
        { name: 'contractor', label: { ar: 'المقاول', en: 'Contractor' }, type: 'relationship', relationTo: 'contractors', index: true, access: { update: typeOpen }, admin: { condition: (d) => d?.customerType === 'contractor' } },
        { name: 'createdBy', label: { ar: 'اتعمل بواسطة', en: 'Created by' }, type: 'text', access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true } },
      ],
    },
    {
      type: 'collapsible',
      label: F.customer,
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'name', label: F.name.label, type: 'text', required: true, maxLength: ORDER_LIMITS.name, access: { update: ownerField } },
            { name: 'phone', label: F.phone.label, type: 'text', required: true, index: true, access: { update: ownerField }, admin: { description: F.phone.help, components: { Cell: '/admin-ui/leads/cells#PhoneCell' } } },
          ],
        },
        { name: 'contactButtons', type: 'ui', admin: { components: { Field: '/admin-ui/leads/LeadSummary#ContactButtons' } } },
        { name: 'email', label: F.email.label, type: 'text', maxLength: ORDER_LIMITS.email, access: { update: ownerField } },
      ],
    },
    {
      type: 'collapsible',
      label: F.delivery,
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'governorate', label: F.governorate.label, type: 'select', required: true, options: opts(GOVERNORATES), access: { update: ownerField } },
            { name: 'area', label: F.area.label, type: 'text', required: true, maxLength: ORDER_LIMITS.area, access: { update: ownerField } },
          ],
        },
        { name: 'address', label: F.address.label, type: 'textarea', required: true, maxLength: ORDER_LIMITS.address, access: { update: ownerField }, admin: { rows: 2 } },
        { name: 'note', label: F.note.label, type: 'textarea', maxLength: ORDER_LIMITS.note, access: { update: ownerField }, admin: { rows: 2 } },
      ],
    },
    {
      type: 'collapsible',
      label: F.items,
      fields: [
        {
          name: 'items',
          label: F.lines.label,
          labels: { singular: F.lines.one, plural: F.lines.label },
          type: 'array',
          required: true,
          minRows: 1,
          access: { update: noClientWrite },
          admin: { readOnly: true },
          fields: [
            {
              type: 'row',
              fields: [
                { name: 'kind', label: { ar: 'نوع البند', en: 'Line type' }, type: 'select', required: true, defaultValue: 'controller', options: [{ value: 'controller', label: { ar: 'كنترولر', en: 'Controller' } }, { value: 'package', label: { ar: 'باقة', en: 'Package' } }] },
                { name: 'model', label: F.model.label, type: 'select', options: optionsOf(PRODUCT_MODELS, MODEL_COPY) },
                { name: 'packageId', label: { ar: 'الباقة', en: 'Package' }, type: 'select', options: SMART_HOME_PACKAGE_IDS.map((id) => ({ value: id, label: id.charAt(0).toUpperCase() + id.slice(1) })) },
                { name: 'qty', label: F.qty.label, type: 'number', required: true },
                { name: 'unitEgp', label: F.unit.label, type: 'number', required: true },
                { name: 'lineEgp', label: F.line.label, type: 'number', required: true },
              ],
            },
          ],
        },
        {
          type: 'row',
          fields: [
            { name: 'subtotalEgp', label: F.subtotal.label, type: 'number', required: true, access: { update: noClientWrite }, admin: { readOnly: true } },
            { name: 'discountEgp', label: { ar: 'الخصم المعتمد', en: 'Approved discount' }, type: 'number', required: true, defaultValue: 0, access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true } },
            { name: 'deliveryEgp', label: F.deliveryFee.label, type: 'number', required: true, access: { update: noClientWrite }, admin: { readOnly: true } },
            { name: 'totalEgp', label: F.total.label, type: 'number', required: true, access: { update: noClientWrite }, admin: { readOnly: true, description: F.total.help } },
          ],
        },
        { name: 'payment', label: F.payment.label, type: 'select', required: true, options: opts(PAYMENT_METHODS), access: { update: noClientWrite } },
      ],
    },
    // R10 (D4): an extra discount on one order needs a reason and the owner's approval; a pending one is not in the total
    {
      type: 'collapsible',
      label: { ar: 'خصم إضافي', en: 'Extra discount' },
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'extraDiscountEgp', label: { ar: 'الخصم (ج.م)', en: 'Discount (EGP)' }, type: 'number', defaultValue: 0, min: 0, admin: { width: '33%' } },
            { name: 'discountStatus', label: { ar: 'حالة الخصم', en: 'Discount status' }, type: 'select', required: true, defaultValue: 'none', options: opts(DISCOUNT_STATUSES), access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, width: '33%' } },
            { name: 'quoteValidDays', label: { ar: 'صلاحية العرض (أيام)', en: 'Quote valid for (days)' }, type: 'number', min: 1, max: 365, admin: { width: '33%' } },
          ],
        },
        { name: 'discountReason', label: { ar: 'سبب الخصم', en: 'Discount reason' }, type: 'text', maxLength: 300 },
        // D4: «وافق» / «ارفض» for the owner on a pending discount; «مستني موافقة المالك» for everyone else
        { name: 'discountDecision', type: 'ui', admin: { components: { Field: '/admin-ui/orders/DiscountDecision#DiscountDecision' } } },
        // R10 (E2): «عرض سعر» opens the printable quote (blocked while a discount is pending)
        { name: 'quoteButton', type: 'ui', admin: { components: { Field: '/admin-ui/print/QuoteButton#QuoteField' } } },
        {
          type: 'row',
          fields: [
            { name: 'discountDecidedBy', label: { ar: 'قرار الخصم من', en: 'Decided by' }, type: 'text', access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, width: '50%' } },
            { name: 'discountDecidedAt', label: { ar: 'وقت القرار', en: 'Decided at' }, type: 'date', access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, width: '50%', components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
          ],
        },
      ],
    },
    {
      type: 'collapsible',
      label: F.followUp,
      fields: [
        {
          type: 'row',
          fields: [
            { name: 'status', label: F.status.label, type: 'select', required: true, defaultValue: 'NEW', options: opts(ORDER_STATUSES) },
            { name: 'paymentStatus', label: F.paymentStatus.label, type: 'select', required: true, defaultValue: 'PENDING', options: opts(PAYMENT_STATUSES), admin: { description: F.paymentStatus.help } },
          ],
        },
        {
          type: 'row',
          fields: [
            { name: 'paidBy', label: F.paidBy.label, type: 'text', access: { update: noClientWrite }, admin: { readOnly: true, width: '50%' } },
            { name: 'paidAt', label: F.paidAt.label, type: 'date', access: { update: noClientWrite }, admin: { readOnly: true, width: '50%', components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
          ],
        },
        // R6: when each status was reached (set by the hook below, shown to the customer on «تابع طلبك»)
        {
          type: 'row',
          fields: (['confirmed', 'shipped', 'delivered', 'cancelled'] as const).map((k) => ({
            name: `${k}At`, label: F[`${k}At`].label, type: 'date' as const, access: { update: noClientWrite }, admin: { readOnly: true, width: '25%', components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } },
          })),
        },
        ...(['confirmed', 'shipped', 'delivered', 'cancelled'] as const).map((k) => ({ name: `${k}By`, type: 'text' as const, access: { update: noClientWrite }, admin: { hidden: true } })),
        {
          name: 'notes',
          label: LEAD_FIELDS.notes.label,
          labels: { singular: LEAD_FIELDS.note.label, plural: LEAD_FIELDS.notes.label },
          type: 'array',
          admin: { description: LEAD_FIELDS.notes.help },
          fields: [
            { name: 'text', label: LEAD_FIELDS.noteText.label, type: 'textarea', required: true, maxLength: 1000 },
            { name: 'by', label: LEAD_FIELDS.noteBy.label, type: 'text', admin: { readOnly: true } },
            { name: 'at', label: LEAD_FIELDS.noteAt.label, type: 'date', admin: { readOnly: true, components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
          ],
        },
      ],
    },
    { name: 'customer', label: F.account.label, type: 'relationship', relationTo: 'customers', access: { update: noClientWrite }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'alertStatus', label: F.alert.label, type: 'select', options: opts(ALERT_STATUSES), access: { update: noClientWrite }, admin: { readOnly: true, position: 'sidebar', description: F.alert.help } },
    {
      type: 'collapsible',
      label: F.technical,
      admin: { initCollapsed: true, position: 'sidebar' },
      fields: [
        { name: 'locale', label: F.locale.label, type: 'select', required: true, options: (['ar', 'en'] as const).map((v) => ({ value: v, label: LOCALE_COPY[v] })), access: { update: noClientWrite } },
        { name: 'consentAt', label: F.consentAt.label, type: 'date', access: { update: noClientWrite }, admin: { readOnly: true, components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
        { name: 'idempotencyKey', type: 'text', unique: true, index: true, admin: { hidden: true }, access: { read: noClientWrite, update: noClientWrite } },
      ],
    },
  ],
  hooks: {
    afterError: [exposeDomainErrorCodes],
    beforeChange: [
      pricingBeforeChange,
      ({ data, originalDoc, req, operation }) => {
        if (operation === 'create') return data;
        // notes are append-only (as on bookings); the payment confirmation is stamped server-side
        type Note = { text?: unknown };
        const before: Note[] = Array.isArray(originalDoc?.notes) ? originalDoc.notes : [];
        const incoming: Note[] = Array.isArray(data?.notes) ? data.notes : before;
        const added = incoming.slice(before.length).filter((n) => String(n?.text ?? '').trim());
        data.notes = [...before, ...added.map((n) => ({ text: String(n.text).slice(0, 1000), by: String(req.user?.id ?? 'system'), at: new Date().toISOString() }))];
        if (data.status && data.status !== originalDoc?.status) Object.assign(data, stampStatus(originalDoc ?? {}, data.status, String(req.user?.id ?? 'system')));
        if (data.paymentStatus && data.paymentStatus !== originalDoc?.paymentStatus) {
          data.paidBy = data.paymentStatus === 'PAID' ? String(req.user?.id ?? 'system') : null;
          data.paidAt = data.paymentStatus === 'PAID' ? new Date().toISOString() : null;
        }
        return data;
      },
    ],
    afterChange: [
      async ({ doc, previousDoc, req, operation }) => {
        if (operation === 'create') return doc;
        if (previousDoc?.status !== doc.status) await auditRow(req, 'order.status', 'order', doc.id, { status: previousDoc?.status }, { status: doc.status });
        if (previousDoc?.paymentStatus !== doc.paymentStatus) await auditRow(req, 'order.payment', 'order', doc.id, { paymentStatus: previousDoc?.paymentStatus }, { paymentStatus: doc.paymentStatus });
        const added = (doc.notes?.length ?? 0) - (previousDoc?.notes?.length ?? 0);
        if (added > 0) await auditRow(req, 'order.note', 'order', doc.id, undefined, { notes: added });
        return doc;
      },
      pricingAfterChange,
      failAfterChangeForTests,
    ],
    afterDelete: [
      async ({ doc, req }) => {
        await auditRow(req, 'order.delete', 'order', doc.id, { code: doc.code }, undefined);
        const contractor = relationId(doc.contractor);
        if (contractor) await refreshContractorCounters(req, contractor);
      },
    ],
  },
};
