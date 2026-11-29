import type { CollectionConfig, FieldAccess } from 'payload';
import { can } from '@otonom/domain';
import { exposeDomainErrorCodes } from '../lib/errors.ts';
import { mfaOk, nobody, perm } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { ALERT_STATUSES, GOVERNORATES, ORDER_LIMITS, ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from '../lib/store.ts';
import { PRODUCT_MODELS } from '../lib/products.ts';
import { failAfterChangeForTests } from '../lib/test-failures.ts';
import { stampStatus } from '../lib/customer.ts';
import { LEAD_FIELDS, LOCALE_COPY, MODEL_COPY, optionsOf, ORDER_F as F, PAGE } from '../admin-ui/copy.ts';

type StaffUser = NonNullable<Parameters<typeof mfaOk>[0]>;
const ownerField: FieldAccess = ({ req }) => !!req.user && mfaOk(req.user as StaffUser) && can((req.user as StaffUser).role, 'leads.export');
const noClientWrite: FieldAccess = () => false;
const opts = (list: ReadonlyArray<{ value: string; ar: string; en: string }>) => list.map((s) => ({ value: s.value, label: { ar: s.ar, en: s.en } }));

/**
 * R5 store orders (owner 2026-11-29). Created only by POST /api/order (server-side prices, consent required), never by
 * the REST API. The team works an order like a booking: status, payment status (who/when recorded, audited) and
 * append-only notes. Personal fields can only be corrected by the OWNER; items and totals are never edited.
 */
export const Orders: CollectionConfig = {
  slug: 'orders',
  labels: { singular: PAGE.order.name, plural: PAGE.orders.name },
  admin: {
    group: false,
    useAsTitle: 'code',
    description: PAGE.orders.line,
    defaultColumns: ['code', 'name', 'phone', 'totalEgp', 'status', 'paymentStatus', 'alertStatus', 'createdAt'],
    listSearchableFields: ['code', 'name', 'phone'],
    components: { beforeListTable: ['/admin-ui/leads/QuickFilters#OrderQuickFilters'] },
  },
  versions: { maxPerDoc: 100 },
  access: {
    read: perm('leads.read'),
    readVersions: perm('leads.read'),
    create: nobody,
    update: perm('leads.write'),
    delete: perm('leads.export'),
  },
  fields: [
    { name: 'code', label: F.code.label, type: 'text', required: true, unique: true, index: true, access: { update: noClientWrite }, admin: { readOnly: true } },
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
                { name: 'model', label: F.model.label, type: 'select', required: true, options: optionsOf(PRODUCT_MODELS, MODEL_COPY) },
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
            { name: 'deliveryEgp', label: F.deliveryFee.label, type: 'number', required: true, access: { update: noClientWrite }, admin: { readOnly: true } },
            { name: 'totalEgp', label: F.total.label, type: 'number', required: true, access: { update: noClientWrite }, admin: { readOnly: true, description: F.total.help } },
          ],
        },
        { name: 'payment', label: F.payment.label, type: 'select', required: true, options: opts(PAYMENT_METHODS), access: { update: noClientWrite } },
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
        { name: 'consentAt', label: F.consentAt.label, type: 'date', required: true, access: { update: noClientWrite }, admin: { readOnly: true, components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
        { name: 'idempotencyKey', type: 'text', unique: true, index: true, admin: { hidden: true }, access: { read: noClientWrite, update: noClientWrite } },
      ],
    },
  ],
  hooks: {
    afterError: [exposeDomainErrorCodes],
    beforeChange: [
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
      failAfterChangeForTests,
    ],
    afterDelete: [async ({ doc, req }) => { await auditRow(req, 'order.delete', 'order', doc.id, { code: doc.code }, undefined); }],
  },
};
