import type { CollectionAfterChangeHook, CollectionAfterDeleteHook, CollectionAfterErrorHook, CollectionBeforeChangeHook, CollectionBeforeDeleteHook, CollectionConfig, FieldAccess, TextFieldSingleValidation, Where } from 'payload';
import { text } from 'payload/shared';
import { can } from '@otonom/domain';
import { mfaOk, staffOnly } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { contractorChangedFields, contractorDeleteRefusal, contractorEmailValid, contractorMobileError, normaliseContractorEmail, normaliseContractorMobile } from '../lib/contractors.ts';
import { BusinessRuleError, exposeDomainErrorCodes } from '../lib/errors.ts';
import { egyptianMobile } from '../lib/leads.ts';
import { GOVERNORATES } from '../lib/store.ts';
import { CONTRACTOR_F as F, CONTRACTOR_V as V, PAGE, pick } from '../admin-ui/copy.ts';

type StaffUser = NonNullable<Parameters<typeof mfaOk>[0]>;
const noClientWrite: FieldAccess = () => false;
const ownerOnly = ({ req }: { req: { user?: unknown } }) => !!req.user && mfaOk(req.user as StaffUser) && can((req.user as StaffUser).role as never, 'leads.export');
const langOfReq = (req?: { i18n?: { language?: string } }) => req?.i18n?.language;

export const CONTRACTOR_TYPES = [
  { value: 'contractor', ar: 'مقاول', en: 'Contractor' },
  { value: 'trader', ar: 'تاجر', en: 'Trader' },
  { value: 'developer', ar: 'شركة تطوير', en: 'Developer' },
  { value: 'other', ar: 'تاني', en: 'Other' },
] as const;

/**
 * C1: an Egyptian mobile (stored +20… like orders and bookings, normalised by the field hook below), and one contractor
 * per mobile, with a plain message instead of the database's unique error. Runs on the server (form state and save).
 */
export const validateContractorMobile: TextFieldSingleValidation = async (value, { req, id }) => {
  const error = contractorMobileError(value);
  if (error === 'REQUIRED') return pick(V.mobileRequired, langOfReq(req));
  if (error === 'INVALID') return pick(V.mobileInvalid, langOfReq(req));
  if (!req?.payload) return true;
  const mobile = egyptianMobile(value) as string;
  const where: Where = id === undefined || id === null ? { mobile: { equals: mobile } } : { and: [{ mobile: { equals: mobile } }, { id: { not_equals: id } }] };
  const taken = await req.payload.count({ collection: 'contractors', where, overrideAccess: true, req });
  return taken.totalDocs > 0 ? pick(V.mobileTaken, langOfReq(req)) : true;
};

/** C1: the e-mail is optional; when given it must look like one (plus Payload's own length check). */
export const validateContractorEmail: TextFieldSingleValidation = (value, options) => {
  if (!contractorEmailValid(value)) return pick(V.emailInvalid, langOfReq(options.req));
  return text(value, options);
};

/** C1: who added the contractor (the staff user id), stamped on the server; nobody can type it. */
export const stampContractorCreatedBy: CollectionBeforeChangeHook = ({ data, req, operation }) => {
  if (operation === 'create') data.createdBy = req.user ? String(req.user.id) : 'system';
  return data;
};

/** C4: a contractor with orders is not deleted (switch «Active» off instead). Checked on the server for every delete. */
export const refuseContractorDeleteWithOrders: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const orders = await req.payload.count({ collection: 'orders', where: { contractor: { equals: id } }, overrideAccess: true, req });
  if (contractorDeleteRefusal(orders.totalDocs)) throw new BusinessRuleError(pick(V.hasOrders, langOfReq(req)), 409);
};

/** Keeps the refusal above readable in the admin (production builds otherwise hide unknown error messages). */
export const contractorErrorMessages: CollectionAfterErrorHook = ({ error }) => {
  const message = (error as { message?: string } | undefined)?.message;
  if (message === V.hasOrders.ar || message === V.hasOrders.en) return { response: { errors: [{ message }] }, status: 409 };
  return undefined;
};

/** Audit: every add and edit (edited field names only, so no personal value lands in the append-only trail). */
export const auditContractorChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req, operation }) => {
  if (operation === 'create') {
    await auditRow(req, 'contractor.create', 'contractor', doc.id, undefined, { companyName: doc.companyName, type: doc.type, active: doc.active });
    return doc;
  }
  const fields = contractorChangedFields(previousDoc, doc);
  if (!fields.length) return doc; // only the order counters moved (kept by the orders hooks)
  const active = fields.includes('active');
  await auditRow(req, 'contractor.update', 'contractor', doc.id, active ? { active: previousDoc?.active } : undefined, { fields, ...(active ? { active: doc.active } : {}) });
  return doc;
};

const auditContractorDelete: CollectionAfterDeleteHook = async ({ doc, req }) => {
  await auditRow(req, 'contractor.delete', 'contractor', doc.id, { companyName: doc.companyName, type: doc.type }, undefined);
};

/**
 * R10 (C, management 2026-12-07): contractors, traders and developers who order from the team (B2B prices). Every
 * staff user can read, add and edit; delete is owner-only and only for a contractor without orders (otherwise switch
 * it off). `ordersCount` / `lastOrderAt` are kept by the orders hooks. Never on the public site; GraphQL off.
 * The stored fields are fixed by the R10 migration; this file only adds words, checks, hooks and display parts.
 */
export const Contractors: CollectionConfig = {
  slug: 'contractors',
  labels: { singular: PAGE.contractor.name, plural: PAGE.contractors.name },
  graphQL: false,
  admin: {
    group: false,
    useAsTitle: 'companyName',
    description: PAGE.contractors.line,
    defaultColumns: ['companyName', 'contactName', 'mobile', 'type', 'ordersCount', 'lastOrderAt'],
    listSearchableFields: ['companyName', 'contactName', 'mobile'],
    components: { beforeListTable: ['/admin-ui/contractors/ContractorsListTools#ContractorsListTools'] },
  },
  access: { read: staffOnly, create: staffOnly, update: staffOnly, delete: ownerOnly },
  fields: [
    { name: 'contractorTop', type: 'ui', admin: { components: { Field: '/admin-ui/contractors/ContractorOrders#ContractorTop' } } },
    { name: 'companyName', label: F.companyName.label, type: 'text', required: true, maxLength: 120 },
    { name: 'contactName', label: F.contactName.label, type: 'text', maxLength: 80 },
    {
      type: 'row',
      fields: [
        {
          name: 'mobile',
          label: F.mobile.label,
          type: 'text',
          required: true,
          unique: true,
          index: true,
          validate: validateContractorMobile,
          hooks: { beforeValidate: [({ value }) => normaliseContractorMobile(value)] },
          admin: { width: '50%', className: 'otn-ltr-input', description: F.mobile.help, components: { Cell: '/admin-ui/leads/cells#PhoneCell' } },
        },
        {
          name: 'email',
          label: F.email.label,
          type: 'text',
          maxLength: 120,
          validate: validateContractorEmail,
          hooks: { beforeValidate: [({ value }) => normaliseContractorEmail(value)] },
          admin: { width: '50%', className: 'otn-ltr-input' },
        },
      ],
    },
    {
      name: 'contactButtons',
      type: 'ui',
      admin: { components: { Field: { path: '/admin-ui/leads/LeadSummary#ContactButtons', clientProps: { phoneField: 'mobile', callLabel: V.call, whatsappLabel: V.whatsapp } } } },
    },
    { name: 'type', label: F.type.label, type: 'select', required: true, defaultValue: 'contractor', options: CONTRACTOR_TYPES.map((t) => ({ value: t.value, label: { ar: t.ar, en: t.en } })) },
    {
      type: 'row',
      fields: [
        { name: 'governorate', label: F.governorate.label, type: 'select', options: GOVERNORATES.map((g) => ({ value: g.value, label: { ar: g.ar, en: g.en } })), admin: { width: '50%' } },
        { name: 'area', label: F.area.label, type: 'text', maxLength: 80, admin: { width: '50%' } },
      ],
    },
    { name: 'address', label: F.address.label, type: 'textarea', maxLength: 300, admin: { rows: 2 } },
    { name: 'notes', label: F.notes.label, type: 'textarea', maxLength: 1000, admin: { rows: 3 } },
    { name: 'contractorOrders', type: 'ui', admin: { components: { Field: '/admin-ui/contractors/ContractorOrders#ContractorOrders' } } },
    { name: 'active', label: F.active.label, type: 'checkbox', defaultValue: true, admin: { position: 'sidebar', description: F.active.help } },
    { name: 'ordersCount', label: F.ordersCount.label, type: 'number', defaultValue: 0, access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'lastOrderAt', label: F.lastOrderAt.label, type: 'date', access: { create: noClientWrite, update: noClientWrite }, admin: { readOnly: true, position: 'sidebar', components: { Field: '/admin-ui/leads/ReadOnlyDate#ReadOnlyDate' } } },
    { name: 'createdBy', type: 'text', access: { create: noClientWrite, update: noClientWrite }, admin: { hidden: true } },
  ],
  hooks: {
    beforeChange: [stampContractorCreatedBy],
    afterChange: [auditContractorChange],
    beforeDelete: [refuseContractorDeleteWithOrders],
    afterDelete: [auditContractorDelete],
    afterError: [contractorErrorMessages, exposeDomainErrorCodes],
  },
  timestamps: true,
};
