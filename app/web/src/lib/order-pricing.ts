/**
 * R10 (D, management 2026-12-07): the money of one order, as pure functions (unit-tested in test/r10-orders.test.ts).
 * The Orders hooks and the staff order endpoint call these with values read from the database; nothing a form sends
 * (unit prices, line totals, subtotal, discount status, tier, total) is ever trusted.
 *
 * - A controller line = the controller's unit price on the order's list (no installation).
 * - A package line = the package total on the order's list: Σ (unit + install) × qty over its published composition.
 * - Totals: subtotal = Σ lines; only an APPROVED extra discount counts; total = subtotal − approved discount + delivery.
 * - D3: the type (customer / contractor) can change only while the order is NEW or CONFIRMED; the lines then take the
 *   prices of the new list at that moment. After SHIPPED / DELIVERED / CANCELLED it is locked.
 * - D4: a discount set by the OWNER is approved at once; by any other role it waits for the owner. A pending discount
 *   is not in the total, and it blocks shipping and the quote.
 */
import { controllerUnit, packageTotal, type PackageLine, type PriceList, type PriceTable } from './pricing.ts';
import { PRODUCT_MODELS, type ProductModel } from './products.ts';
import { SMART_HOME_PACKAGE_IDS, type SmartHomePackageId } from './smart-home-packages.ts';
import { validateOrder, validFee, type Governorate, type OrderErrors, type PaymentMethod, type StoreRules } from './store.ts';
import { CUSTOMER_TYPES, ORDER_SOURCES, type CustomerType, type DiscountStatus, type OrderSource } from './order-vocab.ts';
import { egyptianMobile } from './leads.ts';

export type LineKind = 'controller' | 'package';
/** A line as the team picks it (no money). */
export type OrderLine = { kind: 'controller'; model: ProductModel; qty: number } | { kind: 'package'; packageId: SmartHomePackageId; qty: number };
/** A line as stored on an order (older orders have no kind: they are controller lines). */
export type StoredLine = { kind?: LineKind | null; model?: ProductModel | null; packageId?: SmartHomePackageId | null; qty: number; unitEgp?: number | null; lineEgp?: number | null; id?: string | null };
export type PricedLine = { kind: LineKind; model: ProductModel | null; packageId: SmartHomePackageId | null; qty: number; unitEgp: number; lineEgp: number; id?: string | null };
/** Published package compositions (catalog-packages.items), by package id. */
export type Compositions = Partial<Record<SmartHomePackageId, readonly PackageLine[]>>;
export type OrderPricing = { table: PriceTable; packages: Compositions };

export type OrderRule =
  | 'LINE_UNPRICED'
  | 'TYPE_LOCKED'
  | 'CONTRACTOR_REQUIRED'
  | 'SOURCE_LOCKED'
  | 'DISCOUNT_NOT_WHOLE'
  | 'DISCOUNT_NEGATIVE'
  | 'DISCOUNT_ABOVE_SUBTOTAL'
  | 'DISCOUNT_REASON_REQUIRED'
  | 'DISCOUNT_PENDING'
  | 'DISCOUNT_NOT_PENDING';

/** A refused change: the rule and the order field it belongs to (the hook turns it into a field error). */
export class OrderRuleError extends Error {
  constructor(readonly code: OrderRule, readonly path: string) {
    super(`ORDER_RULE:${code}`);
    this.name = 'OrderRuleError';
  }
}

/** The staff limits of a team order (an online order keeps ORDER_LIMITS: 3 lines, 20 each). */
export const STAFF_ORDER_LIMITS = { maxLines: 10, maxQty: 500, reason: 300, quoteDaysMax: 365, company: 120, contact: 80 } as const;
/** Sources the team can pick («الموقع» is only for online orders). */
export const TEAM_SOURCES = ORDER_SOURCES.filter((s) => s.value !== 'website');
/** The same four values as Contractors.type (checked by the tests). */
export const CONTRACTOR_KINDS = ['contractor', 'trader', 'developer', 'other'] as const;
/** D3: statuses in which the type may still change. */
export const TYPE_OPEN_STATUSES = ['NEW', 'CONFIRMED'] as const;
/** Statuses a pending discount blocks (D4: "can't move to «اتشحن»"; delivering skips shipping, so it is blocked too). */
export const SHIP_STATUSES = ['SHIPPED', 'DELIVERED'] as const;
/** «Confirmed» money: confirmed, shipped or delivered (cancelled and new never count). */
export const CONFIRMED_STATUSES = ['CONFIRMED', 'SHIPPED', 'DELIVERED'] as const;

export const tierOf = (type: string | null | undefined): PriceList => (type === 'contractor' ? 'b2b' : 'b2c');
export const typeSwitchAllowed = (status: string | null | undefined) => (TYPE_OPEN_STATUSES as readonly string[]).includes(String(status ?? 'NEW'));
export const quoteBlocked = (discountStatus: string | null | undefined) => discountStatus === 'pending';
export const shipBlocked = (discountStatus: string | null | undefined, nextStatus: string | null | undefined, prevStatus?: string | null) =>
  discountStatus === 'pending' && (SHIP_STATUSES as readonly string[]).includes(String(nextStatus)) && nextStatus !== prevStatus;
const idOf = (v: unknown): string | null => {
  const raw = v && typeof v === 'object' && 'id' in v ? (v as { id: unknown }).id : v;
  return raw === null || raw === undefined || raw === '' ? null : String(raw);
};
export const relationId = idOf;

/** The unit price of one line on one list. Throws LINE_UNPRICED when it cannot be priced (fail closed). */
export function lineUnit(line: OrderLine | StoredLine, pricing: OrderPricing, tier: PriceList): number {
  let unit = 0;
  if (line.kind === 'package') {
    const id = (line as { packageId?: SmartHomePackageId | null }).packageId;
    const composition = id ? pricing.packages[id] : undefined;
    if (!composition?.length) throw new OrderRuleError('LINE_UNPRICED', 'items');
    try {
      unit = packageTotal(composition, pricing.table, tier);
    } catch {
      throw new OrderRuleError('LINE_UNPRICED', 'items');
    }
  } else {
    const model = (line as { model?: ProductModel | null }).model;
    if (!model || !(PRODUCT_MODELS as readonly string[]).includes(model)) throw new OrderRuleError('LINE_UNPRICED', 'items');
    unit = controllerUnit(model, pricing.table, tier);
  }
  if (!Number.isInteger(unit) || unit <= 0) throw new OrderRuleError('LINE_UNPRICED', 'items');
  return unit;
}

/** Every line priced on one list (a snapshot: unit and line total are stored on the order). Keeps the row ids. */
export function priceLines(lines: ReadonlyArray<OrderLine | StoredLine>, pricing: OrderPricing, tier: PriceList): PricedLine[] {
  return lines.map((l) => {
    const kind: LineKind = l.kind === 'package' ? 'package' : 'controller';
    const unitEgp = lineUnit({ ...l, kind } as OrderLine, pricing, tier);
    const stored = l as StoredLine;
    return {
      kind,
      model: kind === 'controller' ? ((l as { model?: ProductModel | null }).model ?? null) : null,
      packageId: kind === 'package' ? ((l as { packageId?: SmartHomePackageId | null }).packageId ?? null) : null,
      qty: l.qty,
      unitEgp,
      lineEgp: unitEgp * l.qty,
      ...(stored.id ? { id: stored.id } : {}),
    };
  });
}

/** The unit price of every controller and package on both lists (null = cannot be priced): the new-order form. */
export function unitTable(pricing: OrderPricing): Record<PriceList, { controllers: Record<ProductModel, number | null>; packages: Record<SmartHomePackageId, number | null> }> {
  const safe = (fn: () => number) => { try { return fn(); } catch { return null; } };
  const one = (tier: PriceList) => ({
    controllers: Object.fromEntries(PRODUCT_MODELS.map((model) => [model, safe(() => lineUnit({ kind: 'controller', model, qty: 1 }, pricing, tier))])) as Record<ProductModel, number | null>,
    packages: Object.fromEntries(SMART_HOME_PACKAGE_IDS.map((packageId) => [packageId, safe(() => lineUnit({ kind: 'package', packageId, qty: 1 }, pricing, tier))])) as Record<SmartHomePackageId, number | null>,
  });
  return { b2c: one('b2c'), b2b: one('b2b') };
}

/** Delivery as on the online order: 0 while free delivery is on, otherwise the governorate's fee (0 when none is set). */
export function deliveryFee(governorate: Governorate, rules: Pick<StoreRules, 'freeDelivery' | 'fees'>): number {
  const fee = rules.fees[governorate];
  return rules.freeDelivery ? 0 : validFee(fee) ? fee : 0;
}

export type Totals = { subtotalEgp: number; discountEgp: number; deliveryEgp: number; totalEgp: number };
/** subtotal = Σ lines; the extra discount counts only when approved; total = subtotal − approved discount + delivery. */
export function orderTotals(lines: ReadonlyArray<{ lineEgp?: number | null }>, deliveryEgp: number, discount: { amount: number; status: DiscountStatus | string | null | undefined }): Totals {
  const subtotalEgp = lines.reduce((s, l) => s + (typeof l.lineEgp === 'number' ? l.lineEgp : 0), 0);
  const discountEgp = discount.status === 'approved' ? discount.amount : 0;
  const delivery = Number.isInteger(deliveryEgp) && deliveryEgp > 0 ? deliveryEgp : 0;
  return { subtotalEgp, discountEgp, deliveryEgp: delivery, totalEgp: subtotalEgp - discountEgp + delivery };
}

/** The extra discount as typed: whole EGP, 0 … subtotal, and a reason when it is above 0. Empty means 0. */
export function checkDiscount(amount: unknown, reason: unknown, subtotal: number): { ok: true; amount: number; reason: string | null } | { ok: false; code: Extract<OrderRule, `DISCOUNT_${string}`>; path: 'extraDiscountEgp' | 'discountReason' } {
  const raw = amount === null || amount === undefined || amount === '' ? 0 : typeof amount === 'string' ? Number(amount.replace(/,/g, '')) : amount;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) return { ok: false, code: 'DISCOUNT_NOT_WHOLE', path: 'extraDiscountEgp' };
  if (raw < 0) return { ok: false, code: 'DISCOUNT_NEGATIVE', path: 'extraDiscountEgp' };
  if (raw > subtotal) return { ok: false, code: 'DISCOUNT_ABOVE_SUBTOTAL', path: 'extraDiscountEgp' };
  const why = typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim().slice(0, STAFF_ORDER_LIMITS.reason) : '';
  if (raw > 0 && !why) return { ok: false, code: 'DISCOUNT_REASON_REQUIRED', path: 'discountReason' };
  return { ok: true, amount: raw, reason: why || null };
}

/**
 * D4, one save: 0 → none; a new or changed amount → approved when the OWNER sets it, otherwise pending; the same
 * amount keeps its state (the owner decides a pending one with «وافق» / «ارفض», never by saving the form).
 */
export function nextDiscount(prev: { amount: number; status: DiscountStatus | string | null | undefined }, amount: number, byOwner: boolean): { status: DiscountStatus; decided: boolean } {
  if (amount === 0) return { status: 'none', decided: false };
  const prevStatus = (prev.status ?? 'none') as DiscountStatus;
  if (amount === prev.amount && prevStatus !== 'none') return { status: prevStatus, decided: prevStatus === 'approved' || prevStatus === 'rejected' };
  return byOwner ? { status: 'approved', decided: true } : { status: 'pending', decided: false };
}

/** D4: the owner's decision on a pending discount (null when there is nothing pending to decide). */
export function decideDiscount(status: DiscountStatus | string | null | undefined, decision: unknown): DiscountStatus | null {
  if (status !== 'pending') return null;
  return decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : null;
}

/** The fields of an order that the plan reads (the stored document, or the stored document merged with the change). */
export type OrderState = {
  status?: string | null;
  customerType?: CustomerType | string | null;
  priceTier?: PriceList | string | null;
  contractor?: unknown;
  source?: OrderSource | string | null;
  items?: ReadonlyArray<StoredLine> | null;
  deliveryEgp?: number | null;
  extraDiscountEgp?: number | null;
  discountReason?: string | null;
  discountStatus?: DiscountStatus | string | null;
  discountDecidedBy?: string | null;
  discountDecidedAt?: string | null;
};
export type Actor = { id: string; owner: boolean };
export type OrderPlan = {
  data: {
    customerType: CustomerType;
    priceTier: PriceList;
    contractor: string | number | null;
    source: OrderSource;
    items?: PricedLine[];
    subtotalEgp: number;
    discountEgp: number;
    deliveryEgp: number;
    totalEgp: number;
    extraDiscountEgp: number;
    discountReason: string | null;
    discountStatus: DiscountStatus;
    discountDecidedBy: string | null;
    discountDecidedAt: string | null;
  };
  /** true when the lines were priced again on the other list (D3) */
  repriced: boolean;
};

/** True when this change moves the order to the other price list (the caller then loads the prices of the moment). */
export function tierChanges(prev: OrderState, incoming: Partial<OrderState>): boolean {
  const type = incoming.customerType ?? prev.customerType ?? 'customer';
  return tierOf(type) !== (prev.priceTier ?? tierOf(prev.customerType));
}

const typeOf = (v: unknown): CustomerType => ((CUSTOMER_TYPES as ReadonlyArray<{ value: string }>).some((t) => t.value === v) ? (v as CustomerType) : 'customer');
const sourceOf = (v: unknown): OrderSource => ((ORDER_SOURCES as ReadonlyArray<{ value: string }>).some((s) => s.value === v) ? (v as OrderSource) : 'website');
const numberId = (v: string | null): string | number | null => (v !== null && /^\d+$/.test(v) ? Number(v) : v);

/**
 * One update of a stored order (D1/D3/D4), as the hook applies it. `incoming` is what this save sends (a partial
 * document); `decision` is the owner's «وافق» / «ارفض» from the discount endpoint. Throws OrderRuleError.
 */
export function planOrderUpdate(args: { prev: OrderState; incoming: Partial<OrderState>; actor: Actor; now: string; pricing?: OrderPricing | null; decision?: 'approve' | 'reject' | null }): OrderPlan {
  const { prev, incoming, actor, now, pricing, decision } = args;
  const prevType = typeOf(prev.customerType);
  const customerType = typeOf(incoming.customerType ?? prevType);
  const contractor = customerType === 'contractor' ? idOf(incoming.contractor !== undefined ? incoming.contractor : prev.contractor) : null;
  const prevContractor = prevType === 'contractor' ? idOf(prev.contractor) : null;
  // D3: the type (and the contractor) can change only while the order is NEW or CONFIRMED
  if ((customerType !== prevType || contractor !== prevContractor) && !typeSwitchAllowed(prev.status)) throw new OrderRuleError('TYPE_LOCKED', customerType !== prevType ? 'customerType' : 'contractor');
  if (customerType === 'contractor' && !contractor) throw new OrderRuleError('CONTRACTOR_REQUIRED', 'contractor');
  // the source of an online order stays «الموقع»; a team order never becomes one
  const prevSource = sourceOf(prev.source);
  const source = sourceOf(incoming.source ?? prevSource);
  if (source !== prevSource && (source === 'website' || prevSource === 'website')) throw new OrderRuleError('SOURCE_LOCKED', 'source');
  // the lines: unchanged, or priced again on the new list with the prices of this moment (D3)
  const priceTier = tierOf(customerType);
  const prevItems = prev.items ?? [];
  let items: PricedLine[] | undefined;
  if (priceTier !== (prev.priceTier ?? tierOf(prevType))) {
    if (!pricing) throw new Error('ORDER_PRICING_REQUIRED');
    items = priceLines(prevItems, pricing, priceTier);
  }
  const lines = items ?? prevItems.map((l) => ({ lineEgp: typeof l.unitEgp === 'number' ? l.unitEgp * l.qty : l.lineEgp ?? 0 }));
  const subtotal = lines.reduce((s, l) => s + (l.lineEgp ?? 0), 0);
  // D4: the extra discount
  const prevAmount = typeof prev.extraDiscountEgp === 'number' ? prev.extraDiscountEgp : 0;
  const prevStatus = (prev.discountStatus ?? 'none') as DiscountStatus;
  let amount = prevAmount;
  let reason = prev.discountReason ?? null;
  let discountStatus: DiscountStatus = prevStatus;
  let decidedBy = prev.discountDecidedBy ?? null;
  let decidedAt = prev.discountDecidedAt ?? null;
  if (decision) {
    const next = actor.owner ? decideDiscount(prevStatus, decision) : null;
    if (!next) throw new OrderRuleError('DISCOUNT_NOT_PENDING', 'discountStatus');
    discountStatus = next;
    decidedBy = actor.id;
    decidedAt = now;
  } else {
    const checked = checkDiscount('extraDiscountEgp' in incoming ? incoming.extraDiscountEgp : prevAmount, 'discountReason' in incoming ? incoming.discountReason : reason, subtotal);
    if (!checked.ok) throw new OrderRuleError(checked.code, checked.path);
    amount = checked.amount;
    reason = checked.reason;
    const next = nextDiscount({ amount: prevAmount, status: prevStatus }, amount, actor.owner);
    if (next.status !== prevStatus || amount !== prevAmount) {
      discountStatus = next.status;
      decidedBy = next.decided ? actor.id : null;
      decidedAt = next.decided ? now : null;
    }
  }
  // the gate: a pending discount blocks shipping
  const status = incoming.status ?? prev.status ?? 'NEW';
  if (shipBlocked(discountStatus, status, prev.status)) throw new OrderRuleError('DISCOUNT_PENDING', 'status');
  const totals = orderTotals(lines, typeof prev.deliveryEgp === 'number' ? prev.deliveryEgp : 0, { amount, status: discountStatus });
  return {
    data: {
      customerType, priceTier, contractor: numberId(contractor), source,
      ...(items ? { items } : {}),
      ...totals,
      extraDiscountEgp: amount, discountReason: reason, discountStatus, discountDecidedBy: decidedBy, discountDecidedAt: decidedAt,
    },
    repriced: !!items,
  };
}

/**
 * A new order (online or from the team): the tier from the type, the contractor rule, the totals from the server's
 * line prices, and the discount state of whoever creates it. The lines were priced by the server before this call.
 */
export function planOrderCreate(args: { incoming: Partial<OrderState> & { items?: ReadonlyArray<StoredLine> | null }; actor: Actor | null; now: string }): OrderPlan {
  const { incoming, actor, now } = args;
  const customerType = typeOf(incoming.customerType);
  const contractor = customerType === 'contractor' ? idOf(incoming.contractor) : null;
  if (customerType === 'contractor' && !contractor) throw new OrderRuleError('CONTRACTOR_REQUIRED', 'contractor');
  const lines = (incoming.items ?? []).map((l) => ({ ...l, lineEgp: typeof l.unitEgp === 'number' ? l.unitEgp * l.qty : l.lineEgp ?? 0 }));
  const subtotal = lines.reduce((s, l) => s + l.lineEgp, 0);
  const checked = checkDiscount(incoming.extraDiscountEgp, incoming.discountReason, subtotal);
  if (!checked.ok) throw new OrderRuleError(checked.code, checked.path);
  const next = nextDiscount({ amount: 0, status: 'none' }, checked.amount, !!actor?.owner);
  const totals = orderTotals(lines, typeof incoming.deliveryEgp === 'number' ? incoming.deliveryEgp : 0, { amount: checked.amount, status: next.status });
  return {
    data: {
      customerType, priceTier: tierOf(customerType), contractor: numberId(contractor), source: sourceOf(incoming.source),
      ...totals,
      extraDiscountEgp: checked.amount, discountReason: checked.reason, discountStatus: next.status,
      discountDecidedBy: next.decided && actor ? actor.id : null, discountDecidedAt: next.decided ? now : null,
    },
    repriced: false,
  };
}

// ---------------------------------------------------------------- D2: the team's «طلبية جديدة» form, as sent ----
export type NewContractorInput = { companyName: string; contactName: string | null; mobile: string; type: (typeof CONTRACTOR_KINDS)[number] };
export type StaffOrderInput = {
  customerType: CustomerType;
  contractorId: string | null;
  newContractor: NewContractorInput | null;
  lines: OrderLine[];
  source: OrderSource;
  payment: PaymentMethod;
  name: string;
  phone: string;
  email: string | null;
  governorate: Governorate;
  area: string;
  address: string;
  note: string | null;
  locale: 'ar' | 'en';
  quoteValidDays: number | null;
  extraDiscountEgp: unknown;
  discountReason: unknown;
  idempotencyKey: string | null;
};
export type StaffOrderErrors = OrderErrors & Partial<Record<'customerType' | 'contractor' | 'companyName' | 'contactName' | 'contractorMobile' | 'contractorType' | 'source' | 'quoteValidDays' | 'extraDiscountEgp' | 'discountReason', string>>;

const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim() : '');

/**
 * Checks the team's form with the online order's rules (name, mobile, e-mail, governorate, area, address, note,
 * payment among the enabled methods) minus the customer consent, plus the team's own: type, contractor (picked or
 * added), lines (controller or package, qty 1…500, no line twice), a team source, quote days and the discount basics.
 * `defaults` fills the name and mobile from the contractor when they are left empty. Unknown fields are ignored.
 */
export function validateStaffOrder(body: Record<string, unknown>, rules: Pick<StoreRules, 'methods'>, defaults?: { name?: string | null; phone?: string | null } | null): { ok: true; value: StaffOrderInput } | { ok: false; errors: StaffOrderErrors } {
  const errors: StaffOrderErrors = {};
  const customerType = body.customerType === 'contractor' ? 'contractor' : body.customerType === 'customer' ? 'customer' : null;
  if (!customerType) errors.customerType = 'REQUIRED';
  let contractorId: string | null = null;
  let newContractor: NewContractorInput | null = null;
  if (customerType === 'contractor') {
    const nc = body.newContractor && typeof body.newContractor === 'object' ? (body.newContractor as Record<string, unknown>) : null;
    if (nc) {
      const companyName = clean(nc.companyName);
      const contactName = clean(nc.contactName);
      const mobile = egyptianMobile(nc.mobile);
      const type = (CONTRACTOR_KINDS as readonly string[]).includes(String(nc.type ?? 'contractor')) ? (String(nc.type ?? 'contractor') as NewContractorInput['type']) : null;
      if (!companyName) errors.companyName = 'REQUIRED';
      else if ([...companyName].length > STAFF_ORDER_LIMITS.company) errors.companyName = 'TOO_LONG';
      if ([...contactName].length > STAFF_ORDER_LIMITS.contact) errors.contactName = 'TOO_LONG';
      if (!mobile) errors.contractorMobile = typeof nc.mobile === 'string' && nc.mobile.trim() ? 'EGYPTIAN_MOBILE' : 'REQUIRED';
      if (!type) errors.contractorType = 'INVALID';
      if (companyName && mobile && type && !errors.companyName && !errors.contactName) newContractor = { companyName, contactName: contactName || null, mobile, type };
    } else {
      contractorId = idOf(body.contractor);
      if (!contractorId || !/^\d{1,12}$/.test(contractorId)) { contractorId = null; errors.contractor = 'REQUIRED'; }
    }
  }
  // the customer's details: the online order's own rules (consent, locale, key and lines are checked below instead)
  const name = clean(body.name) || clean(defaults?.name);
  const phone = clean(body.phone) || clean(defaults?.phone);
  const base = validateOrder({ ...body, name, phone, consent: true, locale: 'ar', idempotencyKey: 'staff-order-check-0', lines: [{ model: '4r', qty: 1 }] }, rules);
  if (!base.ok) for (const [k, v] of Object.entries(base.errors)) if (v && !['consent', 'locale', 'idempotencyKey', 'lines'].includes(k)) (errors as Record<string, string>)[k] = v;
  const source = TEAM_SOURCES.some((s) => s.value === body.source) ? (body.source as OrderSource) : null;
  if (!source) errors.source = 'REQUIRED';
  const lines: OrderLine[] = [];
  if (!Array.isArray(body.lines) || body.lines.length === 0 || body.lines.length > STAFF_ORDER_LIMITS.maxLines) errors.lines = body.lines && Array.isArray(body.lines) && body.lines.length ? 'TOO_MANY' : 'REQUIRED';
  else {
    for (const raw of body.lines as Array<Record<string, unknown> | null>) {
      const qty = typeof raw?.qty === 'string' && /^\d+$/.test(raw.qty) ? Number(raw.qty) : raw?.qty;
      if (!Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > STAFF_ORDER_LIMITS.maxQty) { errors.lines = 'QTY'; break; }
      let line: OrderLine | null = null;
      if (raw?.kind === 'package' && (SMART_HOME_PACKAGE_IDS as readonly unknown[]).includes(raw.packageId)) line = { kind: 'package', packageId: raw.packageId as SmartHomePackageId, qty: qty as number };
      else if ((raw?.kind === 'controller' || raw?.kind === undefined) && (PRODUCT_MODELS as readonly unknown[]).includes(raw?.model)) line = { kind: 'controller', model: raw!.model as ProductModel, qty: qty as number };
      if (!line) { errors.lines = 'INVALID'; break; }
      const same = lines.some((x) => x.kind === line.kind && (x.kind === 'package' ? x.packageId === (line as { packageId: string }).packageId : x.model === (line as { model: string }).model));
      if (same) { errors.lines = 'DUPLICATE'; break; }
      lines.push(line);
    }
  }
  let quoteValidDays: number | null = null;
  if (body.quoteValidDays !== undefined && body.quoteValidDays !== null && body.quoteValidDays !== '') {
    const d = typeof body.quoteValidDays === 'string' ? Number(body.quoteValidDays) : body.quoteValidDays;
    if (typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= STAFF_ORDER_LIMITS.quoteDaysMax) quoteValidDays = d;
    else errors.quoteValidDays = 'INVALID';
  }
  // the discount: the basics now; "not above the subtotal" once the server has priced the lines
  const pre = checkDiscount(body.extraDiscountEgp, body.discountReason, Number.MAX_SAFE_INTEGER);
  if (!pre.ok) (errors as Record<string, string>)[pre.path] = pre.code;
  const key = typeof body.idempotencyKey === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.idempotencyKey) ? body.idempotencyKey : null;
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null && !key) errors.idempotencyKey = 'INVALID';
  if (Object.keys(errors).length || !base.ok) return { ok: false, errors };
  const v = base.value;
  return {
    ok: true,
    value: {
      customerType: customerType!, contractorId, newContractor, lines, source: source!, payment: v.payment,
      name: v.name, phone: v.phone, email: v.email, governorate: v.governorate, area: v.area, address: v.address, note: v.note,
      locale: body.locale === 'en' ? 'en' : 'ar', quoteValidDays, extraDiscountEgp: body.extraDiscountEgp, discountReason: body.discountReason, idempotencyKey: key,
    },
  };
}

// ---------------------------------------------------------------- D6: «أرقام الموقع» ----
export type NumbersRow = { status?: string | null; customerType?: string | null; totalEgp?: number | null; contractor?: unknown };
const confirmed = (r: NumbersRow) => (CONFIRMED_STATUSES as readonly string[]).includes(String(r.status));
const money = (r: NumbersRow) => (typeof r.totalEgp === 'number' && Number.isFinite(r.totalEgp) ? r.totalEgp : 0);

/** This period's confirmed money, split into customers (website + team customer orders) and contractors. */
export function confirmedSplit(rows: readonly NumbersRow[]): { customers: { total: number; count: number }; contractors: { total: number; count: number } } {
  const out = { customers: { total: 0, count: 0 }, contractors: { total: 0, count: 0 } };
  for (const r of rows) {
    if (!confirmed(r)) continue;
    const side = r.customerType === 'contractor' ? out.contractors : out.customers;
    side.total += money(r);
    side.count += 1;
  }
  return out;
}

/** The top contractors by confirmed money (ties: more orders first, then the smaller id), at most `n`. */
export function topContractors(rows: readonly NumbersRow[], n = 5): Array<{ id: string; total: number; count: number }> {
  const by = new Map<string, { id: string; total: number; count: number }>();
  for (const r of rows) {
    const id = idOf(r.contractor);
    if (!id || r.customerType !== 'contractor' || !confirmed(r)) continue;
    const e = by.get(id) ?? { id, total: 0, count: 0 };
    e.total += money(r);
    e.count += 1;
    by.set(id, e);
  }
  return [...by.values()].sort((a, b) => b.total - a.total || b.count - a.count || Number(a.id) - Number(b.id)).slice(0, n);
}

/** Start of this month and of this year in Cairo, as ISO instants (the «أرقام الموقع» periods). */
export function cairoPeriodStarts(now: Date = new Date()): { month: string; year: string } {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const wall = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  };
  // Cairo's midnight on day 1 = that wall-clock time minus Cairo's offset at that instant (+2, or +3 in summer time)
  const start = (y: number, m: number) => {
    const g = Date.UTC(y, m - 1, 1);
    let t = g - (wall(g) - g);
    t = g - (wall(t) - t);
    return new Date(t).toISOString();
  };
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return { month: start(p.year!, p.month!), year: start(p.year!, 1) };
}
