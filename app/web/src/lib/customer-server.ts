import 'server-only';
/** R6 server helpers for the public pages: the signed-in customer (otn_c) and an order for «تابع طلبك». */
import { cookies } from 'next/headers';
import type { Customer } from '../payload-types.ts';
import { CUSTOMER_COOKIE, readSession, trackTokenOk } from './customer.ts';
import { ORDER_PUBLIC_SELECT } from './public-select.ts';

async function payloadClient() {
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')]);
  return getPayload({ config });
}

/** The customer of this browser, or null (wrong signature, expired, logged out everywhere, or deleted). */
export async function pageCustomer(): Promise<Customer | null> {
  const s = readSession((await cookies()).get(CUSTOMER_COOKIE)?.value);
  if (!s) return null;
  const payload = await payloadClient();
  const c = await payload.findByID({ collection: 'customers', id: s.id, overrideAccess: true, depth: 0 }).catch(() => null);
  return c && (c.sessionVersion ?? 0) === s.v ? c : null;
}

/** R10 (A2): the customer's own orders, with the public order fields only (lib/public-select.ts). */
export async function customerOrders(customerId: string | number) {
  const payload = await payloadClient();
  return (await payload.find({ collection: 'orders', where: { customer: { equals: customerId } }, select: ORDER_PUBLIC_SELECT, overrideAccess: true, depth: 0, limit: 50, pagination: false, sort: '-createdAt' })).docs;
}

/** The order behind a signed track link (public order fields only), or null. */
export async function signedOrder(code: unknown, t: unknown) {
  if (!trackTokenOk(code, t)) return null;
  const payload = await payloadClient();
  return (await payload.find({ collection: 'orders', where: { code: { equals: code as string } }, select: ORDER_PUBLIC_SELECT, overrideAccess: true, depth: 0, limit: 1 })).docs[0] ?? null;
}
