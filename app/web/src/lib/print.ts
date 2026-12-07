/**
 * R10 (E, management 2026-12-07): the admin's printable pages. Pure builders only (unit-tested in test/r10-print.test.ts);
 * the views (src/admin-ui/print/*) read the database and pass the raw values in.
 *
 * - E1 price sheet: the two pages of the official sheets (OTONOM-Packages-B2C/B2B.pdf), built from the `price-list`
 *   global and the published packages, for ONE list only: a customer sheet never carries a contractor number and the
 *   other way round (the model has no field of the other list at all).
 * - E2 quote: one order, from the order's own snapshot (its line prices and totals), never from the live list. Blocked
 *   while an extra discount waits for the owner.
 */
import { can, isStaff } from '@otonom/domain';
import { mfaOk } from './access.ts';
import { days } from './count.ts';
import { itemTotal, packageLineKey, PRICE_ITEMS, type ItemPrices, type PackageLine, type PriceKey, type PriceList, type PriceTable } from './pricing.ts';
import { PRODUCT_MODELS, requireProductByModel, type ProductModel } from './products.ts';
import { PACKAGE_ITEM_KEYS, SMART_HOME_PACKAGE_IDS, SMART_HOME_PACKAGES, type PackageItemKey, type SmartHomePackageId } from './smart-home-packages.ts';
import { PAYMENT_METHODS, storeRulesFrom, type PaymentMethod } from './store.ts';

export type PrintLang = 'ar' | 'en';
type Pair = { ar: string; en: string };

/** `?lang=`; the admin language when absent or unknown. */
export const printLang = (value: unknown, fallback: string | null | undefined): PrintLang => (value === 'en' || value === 'ar' ? value : fallback === 'en' ? 'en' : 'ar');
/** `?tier=`: b2c or b2b; anything else is the customer list (the public one). */
export const sheetTier = (value: unknown): PriceList => (value === 'b2b' ? 'b2b' : 'b2c');
/** `?print=0` turns the automatic print dialog off (screenshots, tests, a second look). */
export const autoPrint = (value: unknown) => value !== '0';
/** The first value of a search parameter. */
export const firstParam = (v: unknown): string | undefined => (Array.isArray(v) ? (typeof v[0] === 'string' ? v[0] : undefined) : typeof v === 'string' ? v : undefined);

// ---- access -----------------------------------------------------------------------------------------------------
type U = { id?: string | number; role?: string | null; _sid?: string; mfaVerifiedSids?: unknown } | null | undefined;
export type PrintAccess = 'ok' | 'login' | 'forbidden';

/**
 * Who may open a printable page: a signed-in staff member with MFA verified for this session; the quote also needs the
 * orders permission (`leads.read`, the same as reading orders). No session or no MFA → the staff sign-in.
 */
export function printAccess(user: U, page: 'sheet' | 'quote'): PrintAccess {
  if (!user) return 'login';
  if (!isStaff(user.role)) return 'forbidden';
  if (!mfaOk(user as Parameters<typeof mfaOk>[0])) return 'login';
  if (page === 'quote' && !can(user.role, 'leads.read')) return 'forbidden';
  return 'ok';
}
export const STAFF_SIGN_IN = '/staff/login';

// ---- money ------------------------------------------------------------------------------------------------------
/** «46,900» (Western digits and a thousands comma in both languages, as the sheets and the site; never rounded). */
export const amount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export const currency = (lang: PrintLang) => (lang === 'ar' ? 'ج.م' : 'EGP');

// ---- E1: the price sheet ----------------------------------------------------------------------------------------
/** A published package as the sheet needs it (id, names, items × qty). */
export type SheetPackageInput = { id: SmartHomePackageId; name: Pair; items: Array<PackageLine & { name?: Pair | null }> };

/** catalog-packages documents (published, active) → the sheet input; null when nothing usable is published. */
export function sheetPackagesFrom(docs: ReadonlyArray<Record<string, unknown>> | null | undefined): SheetPackageInput[] | null {
  const out: SheetPackageInput[] = [];
  for (const d of docs ?? []) {
    if (d?.active === false) continue;
    const id = d?.packageId as SmartHomePackageId;
    if (!(SMART_HOME_PACKAGE_IDS as readonly string[]).includes(id) || out.some((p) => p.id === id)) continue;
    const items: SheetPackageInput['items'] = [];
    for (const it of (Array.isArray(d.items) ? d.items : []) as Array<Record<string, unknown> | null>) {
      const key = it?.key as PackageItemKey;
      const quantity = it?.quantity;
      if (!(PACKAGE_ITEM_KEYS as readonly string[]).includes(key) || typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) continue;
      const model = (PRODUCT_MODELS as readonly string[]).includes(String(it?.model)) ? (it!.model as ProductModel) : null;
      items.push({ key, quantity, model, name: pairOf(it, 'name') });
    }
    if (!items.length) continue;
    out.push({ id, name: pairOf(d, 'name') ?? builtInName(id), items });
  }
  return out.length ? out : null;
}

/** The built-in packages (the same fallback the public site uses when nothing is published). */
export const builtInSheetPackages = (): SheetPackageInput[] =>
  SMART_HOME_PACKAGES.map((p) => ({ id: p.id, name: { ...p.name }, items: p.items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null, name: { ...i.name } })) }));

function pairOf(doc: Record<string, unknown> | null | undefined, field: string): Pair | null {
  const ar = doc?.[`${field}Ar`], en = doc?.[`${field}En`];
  return typeof ar === 'string' && ar.trim() && typeof en === 'string' && en.trim() ? { ar: ar.trim(), en: en.trim() } : null;
}
const builtInName = (id: SmartHomePackageId): Pair => ({ ...(SMART_HOME_PACKAGES.find((p) => p.id === id)?.name ?? { ar: id, en: id }) });

export type SheetItem = { key: PriceKey; name: string; qty: number | null };
export type SheetPackage = { id: SmartHomePackageId; index: string; name: string; total: number; items: SheetItem[] };
export type SheetCell = { qty: number; amount: number } | null;
export type SheetRow = { key: PriceKey; name: string; photo: string; unit: number; install: number; cells: SheetCell[] };
export type SheetController = { key: PriceKey; model: ProductModel; channels: number; photo: string; unit: number };
export type PriceSheet = {
  tier: PriceList;
  lang: PrintLang;
  packages: SheetPackage[];
  rows: SheetRow[];
  controllers: SheetController[];
  /** The controller models inside the packages (for the note under the controllers). */
  packageModels: ProductModel[];
  /** Items whose price on this list is still 0 (the view warns and does not print by itself). */
  missing: PriceKey[];
  updatedAt: string | null;
};

export const MODEL_CHANNELS: Record<ProductModel, number> = { '4r': 4, '6r': 6, '16r': 16 };
const MODEL_OF: Partial<Record<PriceKey, ProductModel>> = { r4: '4r', r6: '6r', r16: '16r' };
/** The same photos as the public packages page and product pages (controllers: lib/products.ts). */
const PHOTO: Record<PriceKey, string> = {
  r16: requireProductByModel('16r').image,
  r6: requireProductByModel('6r').image,
  r4: requireProductByModel('4r').image,
  alexa: '/products/items/alexa.webp',
  ir: '/products/items/ir-remote.webp',
  gas: '/products/items/gas-sensor.webp',
  lock: '/products/items/smart-lock.webp',
  panel: '/products/items/panel.webp',
};

/** The two numbers of one item on ONE list (the other list is never read). */
const tierPrices = (p: ItemPrices, tier: PriceList) => (tier === 'b2c' ? { unit: p.unit, install: p.install } : { unit: p.unitB2b, install: p.installB2b });

/**
 * The sheet of one list: page 1 (the packages, their items × qty and totals) and page 2 (each item's unit and
 * installation, what it adds to each package, the totals, and the three controllers sold alone). Packages print in the
 * order of the official sheet (Premium, Plus, Essential); rows follow the Prices page order. Throws
 * PACKAGE_ITEM_UNPRICED for a controller item without a model (fail closed).
 */
export function buildPriceSheet(input: { table: PriceTable; packages: readonly SheetPackageInput[]; tier: PriceList; lang: PrintLang; updatedAt?: string | Date | null }): PriceSheet {
  const { table, tier, lang } = input;
  const packages = [...input.packages].sort((a, b) => SMART_HOME_PACKAGE_IDS.indexOf(a.id) - SMART_HOME_PACKAGE_IDS.indexOf(b.id));
  // each package's quantity and name per price key
  const lines = packages.map((p) => {
    const byKey = new Map<PriceKey, { qty: number; name: Pair | null }>();
    for (const line of p.items) {
      const key = packageLineKey(line);
      if (!key) throw new Error('PACKAGE_ITEM_UNPRICED');
      const prev = byKey.get(key);
      byKey.set(key, { qty: (prev?.qty ?? 0) + line.quantity, name: prev?.name ?? line.name ?? null });
    }
    return byKey;
  });
  const keys = PRICE_ITEMS.map((i) => i.key).filter((k) => lines.some((m) => m.has(k)));
  const nameOf = (key: PriceKey) => {
    const fromPackage = lines.map((m) => m.get(key)?.name).find(Boolean);
    return (fromPackage ?? PRICE_ITEMS.find((i) => i.key === key)!.label)[lang];
  };
  const rows: SheetRow[] = keys.map((key) => {
    const { unit, install } = tierPrices(table[key], tier);
    return {
      key,
      name: nameOf(key),
      photo: PHOTO[key],
      unit,
      install,
      cells: lines.map((m) => {
        const qty = m.get(key)?.qty;
        return qty ? { qty, amount: itemTotal(table[key], tier) * qty } : null;
      }),
    };
  });
  const sheetPackages: SheetPackage[] = packages.map((p, i) => ({
    id: p.id,
    index: String(i + 1).padStart(2, '0'),
    name: p.name[lang],
    total: rows.reduce((sum, r) => sum + (r.cells[i]?.amount ?? 0), 0),
    items: rows.map((r) => ({ key: r.key, name: r.name, qty: r.cells[i]?.qty ?? null })),
  }));
  const controllers: SheetController[] = (['r4', 'r6', 'r16'] as const).map((key) => {
    const model = MODEL_OF[key]!;
    return { key, model, channels: MODEL_CHANNELS[model], photo: PHOTO[key], unit: tierPrices(table[key], tier).unit };
  });
  const packageModels = [...new Set(packages.flatMap((p) => p.items.filter((i) => i.key === 'controller' && i.model).map((i) => i.model as ProductModel)))];
  const used = new Set<PriceKey>([...keys, ...controllers.map((c) => c.key)]);
  const missing = [...used].filter((k) => {
    const { unit, install } = tierPrices(table[k], tier);
    return MODEL_OF[k] ? unit <= 0 : unit + install <= 0;
  });
  const updated = input.updatedAt ? new Date(input.updatedAt) : null;
  return { tier, lang, packages: sheetPackages, rows, controllers, packageModels, missing, updatedAt: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : null };
}

/** «آخر تحديث»: the newest price change, else when the price list was last saved. */
export function lastUpdated(...dates: Array<string | Date | null | undefined>): string | null {
  const times = dates.map((d) => (d ? new Date(d).getTime() : NaN)).filter((t) => Number.isFinite(t));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/** The words of the sheet (AR / EN). `{tier}` is B2C or B2B. */
export const SHEET_COPY = {
  brand: { ar: 'OTONOM · باقات البيت الذكي · {tier}', en: 'OTONOM SMART HOME · {tier} PACKAGES' },
  titleStart: { ar: 'البيت الذكي', en: 'Smart living' },
  titleMark: { ar: 'بيبدأ من هنا', en: 'starts here' },
  sub: {
    b2c: { ar: 'أسعار العملاء (B2C) · كل الأسعار بالجنيه المصري', en: 'Consumer (B2C) prices · All prices in EGP' },
    b2b: { ar: 'أسعار المقاولين (B2B) · كل الأسعار بالجنيه المصري', en: 'Business (B2B) prices · All prices in EGP' },
  },
  choose: { ar: 'اختار باقتك', en: 'CHOOSE YOUR PACKAGE' },
  three: { ar: 'تلات باقات', en: 'Three packages' },
  packagesTitle: { ar: 'الباقات', en: 'The packages' },
  packageWord: { ar: 'باقة', en: 'Package' },
  includes: { ar: 'شامل التوريد والتركيب', en: 'Includes supply and integration' },
  notIncluded: { ar: 'مش في الباقة دي', en: 'Not in this package' },
  footer: { ar: 'OTONOM · باقات البيت الذكي · {tier}', en: 'OTONOM · Smart Home Packages · {tier}' },
  updated: { ar: 'آخر تحديث', en: 'Last updated' },
  breakdown: { ar: 'تفاصيل الأسعار · {tier}', en: 'PRICE BREAKDOWN · {tier}' },
  howTitle: { ar: 'كل سعر متحسب إزاي', en: 'How each price is built' },
  howLine: {
    ar: 'سعر كل منتج = سعر الوحدة + التركيب. أعمدة الباقات بتوضّح كل منتج بيزوّد قد إيه على الباقة.',
    en: 'Each item is priced as unit price plus integration. The package columns show what each item adds to that package.',
  },
  item: { ar: 'المنتج', en: 'ITEM' },
  unit: { ar: 'سعر الوحدة', en: 'UNIT PRICE' },
  install: { ar: 'التركيب', en: 'INTEGRATION' },
  packageTotal: { ar: 'إجمالي الباقة', en: 'PACKAGE TOTAL' },
  controllers: { ar: 'الكنترولرات الذكية', en: 'Smart controllers' },
  perUnit: { ar: 'سعر الوحدة · {tier}', en: '{tier} PRICE PER UNIT' },
  channels: { ar: 'قنوات', en: 'CHANNELS' },
  controllersIn: { ar: 'الكنترولر اللي في الباقات هو {models}.', en: 'The controller in the packages is the {models}.' },
  controllerAlone: { ar: 'الكنترولر لوحده بسعر الوحدة بس، من غير تركيب.', en: 'A controller on its own is the unit price only, with no installation.' },
  print: { ar: 'اطبع / احفظ PDF', en: 'Print / Save as PDF' },
  missing: { ar: 'في أسعار لسه صفر: {items}. راجع صفحة الأسعار قبل ما تطبع.', en: 'Some prices are still 0: {items}. Check the Prices page before printing.' },
  unpriced: { ar: 'في باقة فيها كنترولر من غير موديل، فمش هينفع نحسب سعرها. صلّحها من صفحة الباقات.', en: "A package has a controller without a model, so its price can't be computed. Fix it on the Packages page." },
} as const satisfies Record<string, Pair | Record<PriceList, Pair>>;

export const fill = (text: string, vars: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
export const tierLabel = (tier: PriceList) => tier.toUpperCase();

// ---- E2: the quote ----------------------------------------------------------------------------------------------
/** The order fields the quote reads (a stored order document). */
export type QuoteOrder = {
  code?: string | null;
  customerType?: string | null;
  name?: string | null;
  phone?: string | null;
  items?: ReadonlyArray<{ kind?: string | null; model?: string | null; packageId?: string | null; qty?: number | null; unitEgp?: number | null; lineEgp?: number | null } | null> | null;
  subtotalEgp?: number | null;
  discountEgp?: number | null;
  deliveryEgp?: number | null;
  totalEgp?: number | null;
  discountStatus?: string | null;
  quoteValidDays?: number | null;
  payment?: string | null;
};
export type QuoteContractor = { companyName?: string | null; contactName?: string | null; mobile?: string | null } | null | undefined;
export type QuoteStore = { cod?: unknown; vodafoneCash?: unknown; instapay?: unknown; vodafoneNumber?: unknown; instapayHandle?: unknown } | null | undefined;

export type QuoteLine = { kind: 'controller' | 'package'; name: string; note: string | null; qty: number; unit: number; total: number };
export type QuoteParty = { kind: 'customer' | 'contractor'; company: string | null; contact: string | null; mobile: string | null };
export type QuoteMethod = { value: PaymentMethod; label: string; detail: string | null };
export type Quote =
  | { blocked: true; code: string }
  | {
      blocked: false;
      code: string;
      party: QuoteParty;
      lines: QuoteLine[];
      subtotal: number;
      /** The approved extra discount; null when there is none (the line is not shown). */
      discount: number | null;
      delivery: number;
      total: number;
      /** «العرض ساري لمدة N يوم» / "Valid for N days"; null when the order has no validity (no line). */
      validity: string | null;
      methods: QuoteMethod[];
    };

export const QUOTE_COPY = {
  title: { ar: 'عرض سعر', en: 'Quote' },
  code: { ar: 'رقم الطلب', en: 'Order code' },
  date: { ar: 'التاريخ', en: 'Date' },
  customer: { ar: 'العميل', en: 'Customer' },
  contractor: { ar: 'المقاول', en: 'Contractor' },
  company: { ar: 'الشركة', en: 'Company' },
  contact: { ar: 'المسؤول', en: 'Contact' },
  name: { ar: 'الاسم', en: 'Name' },
  mobile: { ar: 'الموبايل', en: 'Mobile' },
  from: { ar: 'من', en: 'From' },
  phone: { ar: 'تليفون', en: 'Phone' },
  item: { ar: 'البند', en: 'Item' },
  qty: { ar: 'الكمية', en: 'Qty' },
  unit: { ar: 'سعر الوحدة', en: 'Unit price' },
  lineTotal: { ar: 'القيمة', en: 'Amount' },
  includes: { ar: 'شامل التوريد والتركيب', en: 'Includes supply and integration' },
  subtotal: { ar: 'المجموع', en: 'Subtotal' },
  discount: { ar: 'خصم', en: 'Discount' },
  delivery: { ar: 'التوصيل', en: 'Delivery' },
  free: { ar: 'مجاني', en: 'Free' },
  total: { ar: 'الإجمالي', en: 'Total' },
  egp: { ar: 'كل الأسعار بالجنيه المصري.', en: 'All prices in EGP.' },
  validity: { ar: 'العرض ساري لمدة {days}', en: 'Valid for {days}' },
  payment: { ar: 'طرق الدفع', en: 'Payment methods' },
  questions: { ar: 'لأي استفسار كلّمنا على', en: 'Questions? Call us on' },
  controller: { ar: 'كنترولر {model}', en: '{model} controller' },
  package: { ar: 'باقة {name}', en: '{name} package' },
  blocked: { ar: 'عرض السعر مقفول لحد ما المالك يوافق على الخصم أو يرفضه.', en: 'The quote is locked until the owner approves or rejects the discount.' },
  notFound: { ar: 'الطلب ده مش موجود.', en: "This order doesn't exist." },
  denied: { ar: 'الصفحة دي محتاجة صلاحية الطلبات.', en: 'This page needs access to orders.' },
  print: { ar: 'اطبع / احفظ PDF', en: 'Print / Save as PDF' },
  back: { ar: 'ارجع للطلب', en: 'Back to the order' },
} as const satisfies Record<string, Pair>;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * The quote of one order, from its own snapshot only: each line's stored unit price, qty and line total, and the stored
 * subtotal / approved discount / delivery / total. The discount line shows only for an APPROVED discount; the validity
 * line only when the order has one; the payment methods are the ones enabled in the store settings (with the Vodafone
 * Cash number / InstaPay handle when set). Blocked while the discount waits for the owner.
 */
export function buildQuote(input: {
  order: QuoteOrder;
  contractor?: QuoteContractor;
  packageNames?: Partial<Record<SmartHomePackageId, Pair>>;
  store?: QuoteStore;
  lang: PrintLang;
}): Quote {
  const { order, lang } = input;
  const code = text(order.code) ?? '—';
  if (order.discountStatus === 'pending') return { blocked: true, code };
  const lines: QuoteLine[] = [];
  for (const it of order.items ?? []) {
    if (!it) continue;
    const qty = num(it.qty) ?? 0;
    const unit = num(it.unitEgp) ?? 0;
    const total = num(it.lineEgp) ?? unit * qty;
    if (it.kind === 'package' && it.packageId && (SMART_HOME_PACKAGE_IDS as readonly string[]).includes(it.packageId)) {
      const id = it.packageId as SmartHomePackageId;
      const name = (input.packageNames?.[id] ?? builtInName(id))[lang];
      lines.push({ kind: 'package', name: fill(QUOTE_COPY.package[lang], { name }), note: QUOTE_COPY.includes[lang], qty, unit, total });
    } else {
      const model = (PRODUCT_MODELS as readonly string[]).includes(String(it.model)) ? (it.model as ProductModel) : null;
      lines.push({ kind: 'controller', name: model ? fill(QUOTE_COPY.controller[lang], { model: model.toUpperCase() }) : '—', note: null, qty, unit, total });
    }
  }
  const subtotal = num(order.subtotalEgp) ?? lines.reduce((s, l) => s + l.total, 0);
  const approved = order.discountStatus === 'approved' ? num(order.discountEgp) : null;
  const discount = approved && approved > 0 ? approved : null;
  const delivery = num(order.deliveryEgp) ?? 0;
  const total = num(order.totalEgp) ?? subtotal - (discount ?? 0) + delivery;
  const validDays = num(order.quoteValidDays);
  const validity = validDays && Number.isInteger(validDays) && validDays >= 1 ? fill(QUOTE_COPY.validity[lang], { days: days(validDays, lang) }) : null;

  const contractor = order.customerType === 'contractor' && input.contractor && typeof input.contractor === 'object' ? input.contractor : null;
  const party: QuoteParty = contractor
    ? { kind: 'contractor', company: text(contractor.companyName), contact: text(contractor.contactName) ?? text(order.name), mobile: text(contractor.mobile) ?? text(order.phone) }
    : { kind: order.customerType === 'contractor' ? 'contractor' : 'customer', company: null, contact: text(order.name), mobile: text(order.phone) };

  const rules = storeRulesFrom(input.store ?? null);
  const detail: Partial<Record<PaymentMethod, string | null>> = { vodafone_cash: text(input.store?.vodafoneNumber), instapay: text(input.store?.instapayHandle) };
  let enabled = PAYMENT_METHODS.filter((m) => rules.methods[m.value]);
  // nothing switched on (or the settings unreadable): the order's own method, so the quote still says how to pay
  if (!enabled.length) enabled = PAYMENT_METHODS.filter((m) => m.value === order.payment);
  const methods = enabled.map((m) => ({ value: m.value, label: m[lang], detail: detail[m.value] ?? null }));

  return { blocked: false, code, party, lines, subtotal, discount, delivery, total, validity, methods };
}

/** An order reference from `?order=`: the numeric id, or the order code (ORD-2026-XXXXXX). */
export function orderRef(value: unknown): { id: number } | { code: string } | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (/^\d{1,12}$/.test(v)) return { id: Number(v) };
  if (/^ORD-\d{4}-[A-Z0-9]{6}$/.test(v)) return { code: v }; // lib/customer.ts ORDER_CODE_RE
  return null;
}
