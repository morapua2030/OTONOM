/**
 * R5 simple store (owner 2026-11-29): vocabulary, validation and the server-side price of an order. The client never
 * decides a price, a fee, a total or availability: everything here is recomputed from the database values passed in.
 */
import { egyptianMobile } from './leads.ts';
import { PRODUCT_MODELS, type ProductModel } from './products.ts';

export const GOVERNORATES = [
  { value: 'cairo', ar: 'القاهرة', en: 'Cairo' },
  { value: 'giza', ar: 'الجيزة', en: 'Giza' },
  { value: 'alexandria', ar: 'الإسكندرية', en: 'Alexandria' },
  { value: 'qalyubia', ar: 'القليوبية', en: 'Qalyubia' },
  { value: 'sharqia', ar: 'الشرقية', en: 'Sharqia' },
  { value: 'dakahlia', ar: 'الدقهلية', en: 'Dakahlia' },
  { value: 'gharbia', ar: 'الغربية', en: 'Gharbia' },
  { value: 'monufia', ar: 'المنوفية', en: 'Monufia' },
  { value: 'beheira', ar: 'البحيرة', en: 'Beheira' },
  { value: 'kafr-el-sheikh', ar: 'كفر الشيخ', en: 'Kafr El Sheikh' },
  { value: 'damietta', ar: 'دمياط', en: 'Damietta' },
  { value: 'port-said', ar: 'بورسعيد', en: 'Port Said' },
  { value: 'ismailia', ar: 'الإسماعيلية', en: 'Ismailia' },
  { value: 'suez', ar: 'السويس', en: 'Suez' },
  { value: 'north-sinai', ar: 'شمال سيناء', en: 'North Sinai' },
  { value: 'south-sinai', ar: 'جنوب سيناء', en: 'South Sinai' },
  { value: 'red-sea', ar: 'البحر الأحمر', en: 'Red Sea' },
  { value: 'matrouh', ar: 'مطروح', en: 'Matrouh' },
  { value: 'new-valley', ar: 'الوادي الجديد', en: 'New Valley' },
  { value: 'faiyum', ar: 'الفيوم', en: 'Faiyum' },
  { value: 'beni-suef', ar: 'بني سويف', en: 'Beni Suef' },
  { value: 'minya', ar: 'المنيا', en: 'Minya' },
  { value: 'asyut', ar: 'أسيوط', en: 'Asyut' },
  { value: 'sohag', ar: 'سوهاج', en: 'Sohag' },
  { value: 'qena', ar: 'قنا', en: 'Qena' },
  { value: 'luxor', ar: 'الأقصر', en: 'Luxor' },
  { value: 'aswan', ar: 'أسوان', en: 'Aswan' },
] as const;
export type Governorate = (typeof GOVERNORATES)[number]['value'];
export const GOVERNORATE_VALUES = GOVERNORATES.map((g) => g.value) as readonly Governorate[];

export const ORDER_STATUSES = [
  { value: 'NEW', ar: 'جديد', en: 'New' },
  { value: 'CONFIRMED', ar: 'اتأكد', en: 'Confirmed' },
  { value: 'SHIPPED', ar: 'اتشحن', en: 'Shipped' },
  { value: 'DELIVERED', ar: 'اتسلّم', en: 'Delivered' },
  { value: 'CANCELLED', ar: 'اتلغى', en: 'Cancelled' },
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number]['value'];

export const PAYMENT_STATUSES = [
  { value: 'PENDING', ar: 'مستني الدفع', en: 'Waiting for payment' },
  { value: 'PAID', ar: 'اتدفع', en: 'Paid' },
] as const;

export const PAYMENT_METHODS = [
  { value: 'cod', ar: 'الدفع عند الاستلام', en: 'Cash on delivery' },
  { value: 'vodafone_cash', ar: 'فودافون كاش', en: 'Vodafone Cash' },
  { value: 'instapay', ar: 'إنستاباي', en: 'InstaPay' },
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['value'];

export const ALERT_STATUSES = [
  { value: 'SENT', ar: 'اتبعت', en: 'Sent' },
  { value: 'FAILED', ar: 'فشل', en: 'Failed' },
  { value: 'NOT_CONFIGURED', ar: 'مش متظبط', en: 'Not set up' },
] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number]['value'];

/**
 * Built-in controller prices (EGP, whole pounds), used only when the database is unreachable: the R10 customer (B2C)
 * sheet, management 2026-12-07. The site reads the published catalog-controllers prices; the admin can change them.
 */
export const DEFAULT_PRICES: Record<ProductModel, number> = { '4r': 4500, '6r': 5000, '16r': 9000 };

export const ORDER_LIMITS = { nameMin: 2, name: 60, email: 120, area: 80, address: 300, note: 500, maxQty: 20, maxLines: 3 } as const;

/** Prices and availability as the database has them (catalog-controllers), and the store settings. */
export type StoreCatalog = Record<ProductModel, { priceEgp: number | null; available: boolean }>;
export type StoreRules = {
  open: boolean;
  freeDelivery: boolean;
  fees: Partial<Record<Governorate, number>>;
  methods: Record<PaymentMethod, boolean>;
};

export type OrderInput = {
  name: string;
  phone: string;
  email: string | null;
  governorate: Governorate;
  area: string;
  address: string;
  note: string | null;
  payment: PaymentMethod;
  locale: 'ar' | 'en';
  lines: Array<{ model: ProductModel; qty: number }>;
  consent: true;
  idempotencyKey: string;
};
export type OrderErrors = Partial<Record<'name' | 'phone' | 'email' | 'governorate' | 'area' | 'address' | 'note' | 'payment' | 'locale' | 'lines' | 'consent' | 'idempotencyKey', string>>;

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(CONTROL, '').replace(/\s+/g, ' ').trim() : '');
const chars = (s: string) => [...s].length;

/** Server-side validation of an order form. Rejects (never truncates) over-long fields; unknown fields are ignored. */
export function validateOrder(body: Record<string, unknown>, rules: Pick<StoreRules, 'methods'>): { ok: true; value: OrderInput } | { ok: false; errors: OrderErrors } {
  const errors: OrderErrors = {};
  const name = text(body.name);
  if (!name) errors.name = 'REQUIRED';
  else if (chars(name) < ORDER_LIMITS.nameMin) errors.name = 'TOO_SHORT';
  else if (chars(name) > ORDER_LIMITS.name) errors.name = 'TOO_LONG';
  const phone = egyptianMobile(body.phone);
  if (!phone) errors.phone = typeof body.phone === 'string' && body.phone.trim() ? 'EGYPTIAN_MOBILE' : 'REQUIRED';
  const emailRaw = text(body.email).toLowerCase();
  if (emailRaw && (chars(emailRaw) > ORDER_LIMITS.email || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(emailRaw))) errors.email = 'INVALID';
  const governorate = typeof body.governorate === 'string' && (GOVERNORATE_VALUES as readonly string[]).includes(body.governorate) ? (body.governorate as Governorate) : null;
  if (!governorate) errors.governorate = 'REQUIRED';
  const area = text(body.area);
  if (!area) errors.area = 'REQUIRED';
  else if (chars(area) > ORDER_LIMITS.area) errors.area = 'TOO_LONG';
  const address = text(body.address);
  if (!address) errors.address = 'REQUIRED';
  else if (chars(address) > ORDER_LIMITS.address) errors.address = 'TOO_LONG';
  const note = text(body.note);
  if (chars(note) > ORDER_LIMITS.note) errors.note = 'TOO_LONG';
  const payment = typeof body.payment === 'string' && PAYMENT_METHODS.some((m) => m.value === body.payment) ? (body.payment as PaymentMethod) : null;
  if (!payment || !rules.methods[payment]) errors.payment = 'UNAVAILABLE';
  const locale = body.locale === 'en' ? 'en' : body.locale === 'ar' ? 'ar' : null;
  if (!locale) errors.locale = 'INVALID';
  if (body.consent !== true) errors.consent = 'REQUIRED';
  const key = typeof body.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.idempotencyKey) ? body.idempotencyKey : null;
  if (!key) errors.idempotencyKey = 'INVALID';
  const lines: OrderInput['lines'] = [];
  if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > ORDER_LIMITS.maxLines) errors.lines = 'INVALID';
  else {
    for (const l of body.lines as Array<{ model?: unknown; qty?: unknown } | null>) {
      const model = typeof l?.model === 'string' && (PRODUCT_MODELS as readonly string[]).includes(l.model) ? (l.model as ProductModel) : null;
      const qty = Number.isInteger(l?.qty) ? (l?.qty as number) : NaN;
      if (!model || !(qty >= 1 && qty <= ORDER_LIMITS.maxQty) || lines.some((x) => x.model === model)) { errors.lines = 'INVALID'; break; }
      lines.push({ model, qty });
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, phone: phone!, email: emailRaw || null, governorate: governorate!, area, address, note: note || null, payment: payment!, locale: locale!, lines, consent: true, idempotencyKey: key! } };
}

export type PricedOrder = {
  items: Array<{ model: ProductModel; qty: number; unitEgp: number; lineEgp: number }>;
  subtotalEgp: number;
  deliveryEgp: number;
  totalEgp: number;
};

/**
 * The order's price from the database values only. Fails when a board is not available or has no valid price; the
 * delivery fee is 0 while free delivery is on, otherwise the governorate's fee (0 when none is set).
 */
export function priceOrder(lines: OrderInput['lines'], governorate: Governorate, catalog: StoreCatalog, rules: Pick<StoreRules, 'freeDelivery' | 'fees'>): { ok: true; value: PricedOrder } | { ok: false; code: 'UNAVAILABLE'; models: ProductModel[] } {
  const unavailable = lines.filter((l) => !catalog[l.model]?.available || !validPrice(catalog[l.model]?.priceEgp)).map((l) => l.model);
  if (unavailable.length) return { ok: false, code: 'UNAVAILABLE', models: unavailable };
  const items = lines.map((l) => {
    const unitEgp = catalog[l.model].priceEgp as number;
    return { model: l.model, qty: l.qty, unitEgp, lineEgp: unitEgp * l.qty };
  });
  const subtotalEgp = items.reduce((s, i) => s + i.lineEgp, 0);
  const fee = rules.fees[governorate];
  const deliveryEgp = rules.freeDelivery ? 0 : validFee(fee) ? fee : 0;
  return { ok: true, value: { items, subtotalEgp, deliveryEgp, totalEgp: subtotalEgp + deliveryEgp } };
}

export const validPrice = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1_000_000;
export const validFee = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000;

/** R10: an order line's short name: the controller model («16R») or, for a package line, the package («Plus»). */
export type LineLike = { kind?: string | null; model?: string | null; packageId?: string | null; qty: number };
export function lineName(i: Omit<LineLike, 'qty'>): string {
  if (i.kind === 'package' || (!i.model && i.packageId)) {
    const id = String(i.packageId ?? '');
    return id ? id.charAt(0).toUpperCase() + id.slice(1) : '—';
  }
  return i.model ? i.model.toUpperCase() : '—';
}

/** «2× 16R، 1× Plus» / "2× 16R, 1× Plus". */
export function itemSummary(items: ReadonlyArray<LineLike>, locale: 'ar' | 'en' = 'ar'): string {
  return items.map((i) => `${i.qty}× ${lineName(i)}`).join(locale === 'ar' ? '، ' : ', ');
}

/** The checkout is shown only when the store is open AND the privacy text (with its orders part) AND the returns text are approved. */
export function storeVisible(s: { open: boolean; privacyApproved: boolean; ordersPrivacyApproved: boolean; returnsApproved: boolean }): boolean {
  return s.open && s.privacyApproved && s.ordersPrivacyApproved && s.returnsApproved;
}

/** Store rules from the raw `store-settings` global (fail closed: anything unreadable means closed / off). */
type RawStore = { open?: unknown; freeDelivery?: unknown; fees?: unknown; cod?: unknown; vodafoneCash?: unknown; instapay?: unknown } | null | undefined;
export function storeRulesFrom(g: RawStore): StoreRules {
  const fees: StoreRules['fees'] = {};
  for (const row of (Array.isArray(g?.fees) ? g.fees : []) as Array<{ governorate?: unknown; feeEgp?: unknown } | null>) {
    const gov = row?.governorate;
    if (typeof gov === 'string' && (GOVERNORATE_VALUES as readonly string[]).includes(gov) && validFee(row?.feeEgp)) fees[gov as Governorate] = row.feeEgp;
  }
  return {
    open: g?.open === true,
    freeDelivery: g?.freeDelivery !== false,
    fees,
    methods: { cod: g?.cod === true, vodafone_cash: g?.vodafoneCash === true, instapay: g?.instapay === true },
  };
}

/** Prices and availability from the raw catalog-controllers documents (a missing board is unavailable). */
export function storeCatalogFrom(docs: Array<{ model?: unknown; priceEgp?: unknown; available?: unknown }> | null | undefined): StoreCatalog {
  const out = Object.fromEntries(PRODUCT_MODELS.map((m) => [m, { priceEgp: null, available: false }])) as StoreCatalog;
  for (const d of docs ?? []) {
    if (typeof d?.model !== 'string' || !(PRODUCT_MODELS as readonly string[]).includes(d.model)) continue;
    out[d.model as ProductModel] = { priceEgp: validPrice(d.priceEgp) ? d.priceEgp : null, available: d.available === true };
  }
  return out;
}

/** EGP amount with Western digits and a thousands separator, e.g. «8,000 ج.م» / "EGP 8,000". */
export const egp = (n: number, locale: 'ar' | 'en') => (locale === 'ar' ? `${n.toLocaleString('en-US')} ج.م` : `EGP ${n.toLocaleString('en-US')}`);
