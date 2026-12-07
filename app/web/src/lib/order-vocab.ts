/**
 * R10 (D1): the order vocabulary for the ADMIN only — who an order is for, its price list, where it came from and the
 * extra-discount states. Kept out of lib/store.ts, which the public cart and checkout bundle, so no contractor or
 * price-list wording can ship to a visitor's browser (A2).
 */
/** R10 (D1): who an order is for, its price list, where it came from, and the extra-discount states. */
export const CUSTOMER_TYPES = [
  { value: 'customer', ar: 'عميل', en: 'Customer' },
  { value: 'contractor', ar: 'مقاول', en: 'Contractor' },
] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number]['value'];
export const PRICE_TIERS = [
  { value: 'b2c', ar: 'أسعار العملاء', en: 'Customer prices (B2C)' },
  { value: 'b2b', ar: 'أسعار المقاولين', en: 'Contractor prices (B2B)' },
] as const;
export const ORDER_SOURCES = [
  { value: 'website', ar: 'الموقع', en: 'Website' },
  { value: 'whatsapp', ar: 'واتساب', en: 'WhatsApp' },
  { value: 'phone', ar: 'تليفون', en: 'Phone' },
  { value: 'visit', ar: 'زيارة', en: 'Visit' },
  { value: 'other', ar: 'تاني', en: 'Other' },
] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number]['value'];
export const DISCOUNT_STATUSES = [
  { value: 'none', ar: 'مفيش', en: 'None' },
  { value: 'pending', ar: 'مستني موافقة المالك', en: "Waiting for the owner's approval" },
  { value: 'approved', ar: 'اتوافق عليه', en: 'Approved' },
  { value: 'rejected', ar: 'اترفض', en: 'Rejected' },
] as const;
export type DiscountStatus = (typeof DISCOUNT_STATUSES)[number]['value'];
