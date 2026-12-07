import type { CollectionBeforeChangeHook, Payload, PayloadRequest } from 'payload';
import { can } from '@otonom/domain';
import type { CatalogController, CatalogPackage } from '../payload-types.ts';
import { afterCommit } from './after-commit.ts';
import { canPublishSiteContent, revalidateSiteContent } from './content-workflow.ts';
import { modelKey, packagePriceFor, priceTableFrom, type PackageLine, type PriceTable } from './pricing.ts';

/**
 * R10 (B): the price list → what the site shows. The `price-list` global (staff-only) is the one source; the public site
 * keeps reading the PUBLISHED catalog prices, which follow it:
 * - catalog-controllers.priceEgp = the controller's B2C unit price (set by the Prices page Save);
 * - catalog-packages.priceEgp = the package's B2C total, Σ (unit + install) × qty (the `packagePriceHook` on every
 *   package save, so it also follows an edit of the package's items).
 * Both are read-only in the admin; they change only through here.
 */

type U = Parameters<typeof canPublishSiteContent>[0];

/** B1: who may change prices: the people who can edit AND publish controllers and packages today. */
export function canEditPrices(user: U): boolean {
  return canPublishSiteContent(user) && can(user?.role, 'content.edit');
}

/** The stored price list and when it was last saved (inside the caller's transaction when `req` has one). */
export async function loadPriceList(payload: Payload, req?: PayloadRequest): Promise<{ table: PriceTable; updatedAt: string | null }> {
  const doc = await payload.findGlobal({ slug: 'price-list', depth: 0, overrideAccess: true, ...(req ? { req } : {}) });
  return { table: priceTableFrom(doc as Parameters<typeof priceTableFrom>[0]), updatedAt: typeof doc?.updatedAt === 'string' ? doc.updatedAt : null };
}

export async function loadPriceTable(payload: Payload, req?: PayloadRequest): Promise<PriceTable> {
  return (await loadPriceList(payload, req)).table;
}

/**
 * catalog-packages beforeChange: the stored price is the computed B2C total of the items being saved (draft or publish,
 * an admin edit or the price sync). Fail safe: while the price list is empty, or an item cannot be priced, the stored
 * value stays as it is (never 0).
 */
export const packagePriceHook: CollectionBeforeChangeHook = async ({ data, originalDoc, req }) => {
  if (!data) return data;
  const items = (Array.isArray(data.items) ? data.items : originalDoc?.items) as PackageLine[] | undefined;
  const price = packagePriceFor(items, await loadPriceTable(req.payload, req));
  if (price !== null) data.priceEgp = price;
  return data;
};

export type CatalogSync = { controllers: string[]; packages: string[]; skipped: string[] };

/** A document's own content (what a save sends back), without its id, timestamps and status. */
function contentOf(doc: object): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...doc };
  for (const key of ['id', 'createdAt', 'updatedAt', '_status']) delete rest[key];
  return rest;
}

/**
 * Publishes the PUBLISHED content of a controller or package with `patch` applied (a new version; the history is kept).
 * A newer unpublished draft (an editor's work waiting for review) is never published by this: it is saved again on top
 * as the current draft, with the same patch, so the editor's work stays where it was.
 */
async function republish<T extends CatalogController | CatalogPackage>(
  payload: Payload,
  req: PayloadRequest,
  collection: 'catalog-controllers' | 'catalog-packages',
  published: T,
  patch: Record<string, unknown>,
  context?: Record<string, unknown>,
) {
  const latest = (await payload.findByID({ collection, id: published.id, draft: true, depth: 0, overrideAccess: true, req })) as T | null;
  const pending = latest && latest._status === 'draft' ? latest : null;
  const common = { collection, id: published.id, depth: 0, overrideAccess: true, req, ...(context ? { context } : {}) } as const;
  await payload.update({ ...common, draft: false, data: { ...contentOf(published), ...patch, _status: 'published' } as never });
  if (pending) await payload.update({ ...common, draft: true, data: { ...contentOf(pending), ...patch, _status: 'draft' } as never });
}

/**
 * After the price list changed: the 3 controllers' store price and the 3 packages' stored total follow it, as PUBLISHED
 * changes through the normal save (review state, audit, versions), using the caller's transaction. The site cache is
 * expired after the commit, so the site shows the change within 30 s. Returns what changed.
 */
export async function syncCatalogFromPrices(payload: Payload, req: PayloadRequest, table: PriceTable, opts: { context?: Record<string, unknown> } = {}): Promise<CatalogSync> {
  const out: CatalogSync = { controllers: [], packages: [], skipped: [] };
  const published = { draft: false, overrideAccess: true, depth: 0, limit: 50, pagination: false, req, where: { _status: { equals: 'published' } } } as const;
  const controllers = (await payload.find({ collection: 'catalog-controllers', ...published })).docs;
  for (const doc of controllers) {
    if (!doc.model) continue;
    const target = table[modelKey(doc.model)].unit;
    if (!(Number.isInteger(target) && target > 0)) {
      out.skipped.push(`controller:${doc.model}`);
      continue;
    }
    if (doc.priceEgp === target) continue;
    await republish(payload, req, 'catalog-controllers', doc, { priceEgp: target }, opts.context);
    out.controllers.push(doc.model);
  }
  const packages = (await payload.find({ collection: 'catalog-packages', ...published })).docs;
  for (const doc of packages) {
    const target = packagePriceFor(doc.items as PackageLine[] | null | undefined, table);
    if (target === null) {
      out.skipped.push(`package:${doc.packageId}`);
      continue;
    }
    if (doc.priceEgp === target) continue;
    // the package hook sets the price from the items being saved (the published ones, then the pending draft's)
    await republish(payload, req, 'catalog-packages', doc, {}, opts.context);
    out.packages.push(doc.packageId);
  }
  if (out.controllers.length || out.packages.length) await afterCommit(req, async () => revalidateSiteContent());
  return out;
}
