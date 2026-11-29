import type { CollectionConfig, FieldAccess } from 'payload';
import { nobody, perm } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { CUSTOMER_F as F, PAGE } from '../admin-ui/copy.ts';

const noClientWrite: FieldAccess = () => false;

/**
 * R6 optional customer accounts (owner 2026-11-29). NOT an auth collection: customers sign in with an e-mail code or
 * Google through /api/customer/* and get their own cookie (otn_c), which Payload and /admin never read. Created and
 * changed only by those endpoints; the team can read the list and the OWNER can delete a record (orders stay).
 */
export const Customers: CollectionConfig = {
  slug: 'customers',
  labels: { singular: PAGE.customer.name, plural: PAGE.customers.name },
  admin: {
    group: false,
    useAsTitle: 'email',
    description: PAGE.customers.line,
    defaultColumns: ['name', 'email', 'loginMethod', 'ordersCount', 'createdAt'],
    listSearchableFields: ['email', 'name'],
  },
  access: { read: perm('leads.read'), create: nobody, update: nobody, delete: perm('leads.export') },
  fields: [
    { name: 'email', label: F.email.label, type: 'email', required: true, unique: true, index: true, access: { update: noClientWrite }, admin: { readOnly: true } },
    { name: 'name', label: F.name.label, type: 'text', maxLength: 60, admin: { readOnly: true } },
    {
      name: 'loginMethod',
      label: F.loginMethod.label,
      type: 'select',
      required: true,
      options: [
        { value: 'email', label: F.methodEmail.label },
        { value: 'google', label: F.methodGoogle.label },
      ],
      admin: { readOnly: true },
    },
    {
      name: 'ordersCount',
      label: F.orders.label,
      type: 'number',
      virtual: true,
      admin: { readOnly: true },
      hooks: {
        afterRead: [async ({ data, req }) => (data?.id ? (await req.payload.count({ collection: 'orders', where: { customer: { equals: data.id } }, overrideAccess: true, req })).totalDocs : 0)],
      },
    },
    { name: 'phone', label: F.phone.label, type: 'text', maxLength: 20, admin: { readOnly: true } },
    { name: 'governorate', label: F.governorate.label, type: 'text', maxLength: 40, admin: { readOnly: true } },
    { name: 'area', label: F.area.label, type: 'text', maxLength: 80, admin: { readOnly: true } },
    { name: 'address', label: F.address.label, type: 'textarea', maxLength: 300, admin: { readOnly: true } },
    { name: 'lastLoginAt', label: F.lastLoginAt.label, type: 'date', admin: { readOnly: true, components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
    { name: 'googleSub', type: 'text', index: true, admin: { hidden: true }, access: { read: noClientWrite, update: noClientWrite } },
    { name: 'sessionVersion', type: 'number', defaultValue: 0, admin: { hidden: true }, access: { read: noClientWrite, update: noClientWrite } },
  ],
  hooks: {
    afterDelete: [async ({ doc, req }) => { await auditRow(req, 'customer.delete', 'customer', doc.id, undefined, undefined); }],
  },
};
