import type { CollectionConfig, Field, FieldAccess, GlobalConfig } from 'payload';
import { nobody, staffOnly } from '../lib/access.ts';
import { PRICE_ITEMS, PRICE_LISTS, PRICE_PARTS } from '../lib/pricing.ts';

/**
 * R10 (management 2026-12-07): two price lists. The customer list (B2C) is what the public site shows; the contractor
 * list (B2B) lives in the admin only. Both are stored here, one group per item (the 3 controllers and the 5 package
 * items), and edited on the «الأسعار» page (one Save, server-side checks, every change logged in `price-changes`).
 *
 * Leak rule (A2): the whole global is staff-only (anonymous REST/GraphQL get nothing), every B2B field also has its own
 * read access, and GraphQL is off. The public site never reads this global: it reads the published controller prices
 * (catalog-controllers.priceEgp) and package totals (catalog-packages.priceEgp), which the Save keeps in sync.
 */
const staffField: FieldAccess = ({ req }) => !!req.user && staffOnly({ req } as Parameters<typeof staffOnly>[0]) === true;
const money = (name: string, b2b: boolean): Field => ({
  name,
  type: 'number',
  required: true,
  defaultValue: 0,
  min: 0,
  max: 1_000_000,
  ...(b2b ? { access: { read: staffField, create: () => false, update: () => false } } : { access: { create: () => false, update: () => false } }),
  admin: { readOnly: true, width: '25%' },
});

export const PriceList: GlobalConfig = {
  slug: 'price-list',
  label: { ar: 'الأسعار', en: 'Prices' },
  graphQL: false,
  admin: { hidden: true, description: { ar: 'سعر العملاء بيظهر على الموقع، وسعر المقاولين هنا بس.', en: 'Customer prices show on the site. Contractor prices stay here.' } },
  // writes go through the Prices page endpoint only (checks, history, sync to the site)
  access: { read: staffOnly, update: nobody },
  fields: PRICE_ITEMS.map((item) => ({
    name: item.key,
    type: 'group',
    label: item.label,
    fields: [{ type: 'row', fields: [money('unit', false), money('install', false), money('unitB2b', true), money('installB2b', true)] }],
  })) as Field[],
};

/** R10 (B4): every saved price change: who, when, item, list, field, old and new value. Written by the Save only. */
export const PriceChanges: CollectionConfig = {
  slug: 'price-changes',
  labels: { singular: { ar: 'تغيير سعر', en: 'Price change' }, plural: { ar: 'تغييرات الأسعار', en: 'Price changes' } },
  graphQL: false,
  admin: { hidden: true, useAsTitle: 'item', defaultColumns: ['item', 'list', 'part', 'oldValue', 'newValue', 'by', 'createdAt'] },
  access: { read: staffOnly, create: nobody, update: nobody, delete: nobody },
  fields: [
    { name: 'item', type: 'select', required: true, options: PRICE_ITEMS.map((i) => ({ value: i.key, label: i.label })) },
    { name: 'list', type: 'select', required: true, options: PRICE_LISTS.map((l) => ({ value: l.value, label: l.label })) },
    { name: 'part', type: 'select', required: true, options: PRICE_PARTS.map((p) => ({ value: p.value, label: p.label })) },
    { name: 'oldValue', type: 'number', required: true },
    { name: 'newValue', type: 'number', required: true },
    { name: 'by', type: 'relationship', relationTo: 'users' },
  ],
  timestamps: true,
};
