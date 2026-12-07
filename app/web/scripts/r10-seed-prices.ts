// R10 (management 2026-12-07) data step for the two price lists, run by the guarded build step right after the R10
// migration (OTONOM_SEED_EXPECT=r10-prices), or by hand on a disposable database. The decisions are pure and unit-tested
// (src/lib/price-seed.ts):
// - the `price-list` global: each item's group is filled from the official sheets ONLY while all its numbers are 0;
// - the controllers' customer prices: 4R 4,000 → 4,500 and 16R 8,000 → 9,000 ONLY where the published value still
//   equals today's; 6R stays 5,000; any other value is kept and reported in `seedSkipped`;
// - then the price list's customer unit of each controller = the controller's final published price;
// - packages: a package without items gets the built-in composition; a published total that still equals today's
//   (24,000 / 32,000 / 44,000) becomes the computed customer total (25,400 / 34,400 / 46,900 with the sheet prices);
//   any other value is kept and reported in `seedSkipped`.
// Controllers and packages change as PUBLISHED versions through Payload (history kept; a newer unpublished draft is
// saved again on top with the same change, so an editor's work stays), without the review workflow or audit rows
// (systemSeed). Everything is one transaction: all of it or nothing. Idempotent: a second run changes nothing.
// Prints ONE JSON line last: names, actions and customer prices only (never a B2B number, never an env value).
// Usage: tsx scripts/r10-seed-prices.ts [--dry-run]
import { commitTransaction, createLocalReq, getPayload, initTransaction, killTransaction, type Payload, type PayloadRequest } from 'payload';
import config from '../src/payload.config.ts';
import { SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { PRICE_KEYS, priceTableFrom, type PackageLine, type PriceTable } from '../src/lib/pricing.ts';
import { builtinItems, fillPriceList, mirrorControllers, planController, planPackage, type Skipped } from '../src/lib/price-seed.ts';
import { PRODUCT_MODELS, type ProductModel } from '../src/lib/products.ts';
import { SMART_HOME_PACKAGE_IDS, type SmartHomePackageId } from '../src/lib/smart-home-packages.ts';

const dryRun = process.argv.includes('--dry-run');
const ctx = { systemSeed: true };
type Doc = Record<string, unknown> & { id: number | string };

/** A document's own content (what a save sends back), without its id, timestamps and status. */
function contentOf(doc: Doc): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...doc };
  for (const key of ['id', 'createdAt', 'updatedAt', '_status']) delete rest[key];
  return rest;
}

/**
 * Publishes the PUBLISHED content with `patch` applied (a new version). Payload builds an update on the latest version,
 * so the published content is sent in full; a newer unpublished draft is saved again on top with the same patch.
 */
async function republish(payload: Payload, req: PayloadRequest, collection: 'catalog-controllers' | 'catalog-packages', published: Doc, patch: Record<string, unknown>) {
  const latest = (await payload.findByID({ collection, id: published.id, draft: true, depth: 0, overrideAccess: true, req } as never)) as unknown as Doc | null;
  const pending = latest && latest._status === 'draft' ? latest : null;
  const common = { collection, id: published.id, depth: 0, overrideAccess: true, req, context: ctx };
  await payload.update({ ...common, draft: false, data: { ...contentOf(published), ...patch, _status: 'published' } } as never);
  if (pending) await payload.update({ ...common, draft: true, data: { ...contentOf(pending), ...patch, _status: 'draft' } } as never);
  return !!pending;
}

async function main() {
  const payload = await getPayload({ config });
  const req = await createLocalReq({ context: ctx }, payload);
  const started = dryRun ? false : await initTransaction(req);
  const seedSkipped: Array<Skipped & { stored: number | null }> = [];
  const controllers: Record<string, string> = {};
  const packages: Record<string, string> = {};
  let draftsKept = 0;
  try {
    const published = { draft: false, overrideAccess: true, depth: 0, limit: 50, pagination: false, req, where: { _status: { equals: 'published' } } } as const;

    // 1. the price list: fill only the empty groups from the official sheets
    const stored = priceTableFrom((await payload.findGlobal({ slug: 'price-list', depth: 0, overrideAccess: true, req } as never)) as unknown as Parameters<typeof priceTableFrom>[0]);
    const { table: filledTable, filled } = fillPriceList(stored, SHEET_PRICES);

    // 2. the controllers' customer prices (published), only where they still equal today's
    const ctrlDocs = (await payload.find({ collection: 'catalog-controllers', ...published } as never)).docs as unknown as Doc[];
    const finals: Partial<Record<ProductModel, number | null>> = {};
    for (const model of PRODUCT_MODELS) {
      const doc = ctrlDocs.find((d) => d.model === model);
      const plan = planController(model, doc?.priceEgp, !!doc);
      controllers[model] = plan.action;
      if (plan.action === 'skipped') {
        seedSkipped.push({ item: `controller:${model}`, why: plan.why, stored: plan.value });
        finals[model] = plan.value;
        continue;
      }
      finals[model] = plan.action === 'updated' ? plan.to : plan.value;
      if (plan.action === 'updated' && doc && !dryRun) draftsKept += Number(await republish(payload, req, 'catalog-controllers', doc, { priceEgp: plan.to }));
    }

    // 3. the price list's customer unit of each controller follows the controller's final published price
    const { table, mirrored } = mirrorControllers(filledTable, finals);
    const listChanged = filled.length > 0 || mirrored.length > 0;
    if (listChanged && !dryRun) await payload.updateGlobal({ slug: 'price-list', data: table, depth: 0, overrideAccess: true, req, context: ctx } as never);

    // 4. packages: empty compositions filled; today's totals → the computed customer total (the package hook computes
    //    the same number from the price list saved above)
    const pkgDocs = (await payload.find({ collection: 'catalog-packages', ...published } as never)).docs as unknown as Doc[];
    for (const id of SMART_HOME_PACKAGE_IDS) {
      const doc = pkgDocs.find((d) => d.packageId === id);
      if (!doc) {
        packages[id] = 'missing';
        seedSkipped.push({ item: `package:${id}`, why: 'missing', stored: null });
        continue;
      }
      const plan = planPackage(id as SmartHomePackageId, doc.priceEgp, doc.items as PackageLine[] | null | undefined, table as PriceTable);
      packages[id] = plan.action === 'updated' && plan.fillItems ? 'filled' : plan.action;
      if (plan.action === 'skipped') {
        seedSkipped.push({ item: `package:${id}`, why: plan.why, stored: plan.value });
        continue;
      }
      if (plan.action === 'updated' && !dryRun) {
        draftsKept += Number(await republish(payload, req, 'catalog-packages', doc, { priceEgp: plan.to, ...(plan.fillItems ? { items: builtinItems(id as SmartHomePackageId) } : {}) }));
      }
    }

    if (started) await commitTransaction(req);
    const changed = (listChanged ? 1 : 0) + Object.values(controllers).filter((a) => a === 'updated').length + Object.values(packages).filter((a) => a === 'updated' || a === 'filled').length;
    const priceList = filled.length === 0 ? 'kept' : filled.length === PRICE_KEYS.length ? 'filled' : 'partial';
    console.log(JSON.stringify({ seed: 'r10-prices', dryRun, priceList, filled, mirrored, controllers, packages, draftsKept, changed, seedSkipped }));
  } catch (error) {
    if (started) await killTransaction(req);
    throw error;
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(`r10-seed-prices failed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown error'}`);
  process.exit(1);
});
