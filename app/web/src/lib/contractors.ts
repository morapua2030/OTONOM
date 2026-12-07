/**
 * R10 (C, management 2026-12-07): the contractor rules that need no database, shared by the collection hooks, the
 * endpoints and the tests. Mobiles are stored exactly like order and booking mobiles (egyptianMobile → +20…).
 */
import { egyptianMobile } from './leads.ts';

/** A typed mobile → the stored form (+201xxxxxxxxx), or the input unchanged when it is not an Egyptian mobile. */
export function normaliseContractorMobile(raw: unknown): unknown {
  return egyptianMobile(raw) ?? (typeof raw === 'string' ? raw.trim() : raw);
}

/** Why a mobile cannot be saved: empty, or not an Egyptian mobile (010 / 011 / 012 / 015 + 8 digits). */
export function contractorMobileError(raw: unknown): 'REQUIRED' | 'INVALID' | null {
  if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return 'REQUIRED';
  return egyptianMobile(raw) ? null : 'INVALID';
}

/** The optional e-mail: trimmed and lower-cased; empty → null. */
export function normaliseContractorEmail(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const v = raw.trim().toLowerCase();
  return v || null;
}

/** Same shape check as the staff invitation (one @, a dot in the domain, no spaces). Empty is fine (optional). */
export function contractorEmailValid(raw: unknown): boolean {
  if (raw === null || raw === undefined || raw === '') return true;
  return typeof raw === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(raw.trim());
}

/** C4: a contractor with orders is never deleted (switch «Active» off instead). Fails closed: only exactly 0 orders. */
export function contractorDeleteRefusal(orderCount: number): 'HAS_ORDERS' | null {
  return orderCount === 0 ? null : 'HAS_ORDERS';
}

/** Statuses that count as confirmed money (C3): confirmed, shipped, delivered. NEW and CANCELLED never count. */
export const CONFIRMED_ORDER_STATUSES = ['CONFIRMED', 'SHIPPED', 'DELIVERED'] as const;

/** The calendar year in Cairo (an order placed at 00:30 on 1 January Cairo time belongs to the new year). */
export function cairoYear(value: string | number | Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric' }).format(new Date(value)));
}

export type ContractorOrderRow = { status?: string | null; totalEgp?: number | null; createdAt?: string | null };

/** «إجمالي المؤكد السنة دي»: the sum of totalEgp over this Cairo year's confirmed / shipped / delivered orders. */
export function confirmedYearTotal(orders: readonly ContractorOrderRow[], now: Date = new Date()): number {
  const year = cairoYear(now);
  return orders.reduce((sum, o) => {
    if (!o.createdAt || !(CONFIRMED_ORDER_STATUSES as readonly string[]).includes(String(o.status))) return sum;
    if (cairoYear(o.createdAt) !== year) return sum;
    const total = Number(o.totalEgp);
    return Number.isFinite(total) ? sum + total : sum;
  }, 0);
}

/** The fields people edit (audited by name only, so no personal value lands in the append-only trail). */
export const CONTRACTOR_AUDITED_FIELDS = ['companyName', 'contactName', 'mobile', 'email', 'type', 'governorate', 'area', 'address', 'notes', 'active'] as const;

/** Names of the edited fields that changed (the order counters kept by the orders hooks are not edits). */
export function contractorChangedFields(before: Record<string, unknown> | null | undefined, after: Record<string, unknown>): string[] {
  const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
  return CONTRACTOR_AUDITED_FIELDS.filter((k) => !same(before?.[k], after[k]));
}

/** CSV columns of the owner's export (C4): the C1 fields, then the order count and the last order date. */
export const CONTRACTOR_CSV_HEAD = ['companyName', 'contactName', 'mobile', 'email', 'type', 'governorate', 'area', 'address', 'notes', 'active', 'ordersCount', 'lastOrderAt'] as const;

export function contractorCsvRow(d: Record<string, unknown>): unknown[] {
  return CONTRACTOR_CSV_HEAD.map((k) => (k === 'active' ? (d.active === false ? 'no' : 'yes') : k === 'ordersCount' ? (d.ordersCount ?? 0) : d[k]));
}
