import type { PayloadRequest } from 'payload';
import { loadPriceTable } from './pricing-sync.ts';
import type { PackageLine } from './pricing.ts';
import { isSmartHomePackageId, type SmartHomePackageId } from './smart-home-packages.ts';
import type { Compositions, OrderPricing } from './order-pricing.ts';

/**
 * R10 (D): the prices of this moment for an order: the staff-only `price-list` global and the PUBLISHED package
 * compositions (catalog-packages.items). Read inside the caller's transaction (`req`), one query after the other.
 * Staff code only: this holds contractor (B2B) prices and must never reach a public page.
 */
export async function loadOrderPricing(req: PayloadRequest): Promise<OrderPricing> {
  const table = await loadPriceTable(req.payload, req);
  const docs = await req.payload
    .find({ collection: 'catalog-packages', draft: false, overrideAccess: true, depth: 0, limit: 20, pagination: false, req, select: { packageId: true, items: true } })
    .then((r) => r.docs as Array<{ packageId?: unknown; items?: Array<{ key?: unknown; quantity?: unknown; model?: unknown }> | null }>);
  const packages: Compositions = {};
  for (const d of docs) {
    if (!isSmartHomePackageId(d.packageId)) continue;
    const items = (d.items ?? []).filter((i) => typeof i?.key === 'string' && Number.isInteger(i.quantity) && (i.quantity as number) > 0);
    packages[d.packageId as SmartHomePackageId] = items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null }) as PackageLine);
  }
  return { table, packages };
}
