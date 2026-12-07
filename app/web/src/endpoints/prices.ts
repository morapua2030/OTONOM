import { commitTransaction, initTransaction, killTransaction, type Endpoint, type PayloadRequest } from 'payload';
import { PRICE_ISSUE_COPY, PRICES_V } from '../admin-ui/copy.ts';
import { body, guard, jsonRes } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { revalidateSiteContent } from '../lib/content-workflow.ts';
import { bigChanges, priceDiff, priceIssues, priceLimitIssues, priceTableFromInput, PRICE_KEYS, withControllerInstallZero, type PriceTable } from '../lib/pricing.ts';
import { canEditPrices, loadPriceList, syncCatalogFromPrices } from '../lib/pricing-sync.ts';

/**
 * R10 (B3/B4) the «الأسعار» Save: POST /api/prices with the 32 numbers of the table (`prices`), the `basis` the page was
 * loaded with (the list's last save time) and, after a warning, `confirm: true`. Staff-only on the admin host (not in
 * PUBLIC_HOST_ENDPOINTS): session + MFA + `content.edit` (guard), and the person must be able to publish site content
 * (the people who make controllers and packages live today). Answers are never cached (jsonRes: no-store).
 *
 * Nothing is computed from the client except those numbers: controllers' installation is forced to 0, the checks run
 * here, every changed number gets one `price-changes` row (by = the person) and one audit row, and the controllers' and
 * packages' published prices follow in the same transaction (lib/pricing-sync.ts).
 */
type Issue = { code: string; key?: string; field?: string };
const withMessage = (i: Issue) => ({ ...i, message: PRICE_ISSUE_COPY[i.code as keyof typeof PRICE_ISSUE_COPY] ?? PRICES_V.failed });
const toData = (t: PriceTable) => Object.fromEntries(PRICE_KEYS.map((k) => [k, { ...t[k] }]));

export async function savePrices(req: PayloadRequest): Promise<Response> {
  const g = guard(req, 'content.edit');
  if (g) return g;
  if (!canEditPrices(req.user as Parameters<typeof canEditPrices>[0])) return jsonRes(403, { code: 'FORBIDDEN', message: PRICES_V.forbidden });
  const b = await body(req);
  // the client sends numbers only; controllers never carry an installation price
  const after = withControllerInstallZero(priceTableFromInput(b.prices));
  const issues: Issue[] = [...priceIssues(after), ...priceLimitIssues(after)];
  if (issues.length) return jsonRes(422, { code: 'PRICE_INVALID', issues: issues.map(withMessage), message: withMessage(issues[0]).message });

  const own = await initTransaction(req);
  try {
    const current = await loadPriceList(req.payload, req);
    // a page loaded before someone else's save would silently undo it: ask for a reload instead
    if (typeof b.basis === 'string' && current.updatedAt && b.basis !== current.updatedAt) {
      if (own) await killTransaction(req);
      return jsonRes(409, { code: 'STALE', message: PRICES_V.stale });
    }
    const diff = priceDiff(current.table, after);
    if (!diff.length) {
      if (own) await killTransaction(req);
      return jsonRes(200, { code: 'NO_CHANGE', changes: 0, message: PRICES_V.noChange });
    }
    const big = bigChanges(current.table, after);
    if (big.length && b.confirm !== true) {
      if (own) await killTransaction(req);
      return jsonRes(409, { code: 'CONFIRM_BIG_CHANGE', changes: big, message: PRICES_V.confirmLine });
    }
    const saved = await req.payload.updateGlobal({ slug: 'price-list', data: toData(after) as never, depth: 0, overrideAccess: true, req });
    const by = req.user?.id;
    const rows: Array<string | number> = [];
    for (const d of diff) {
      const row = await req.payload.create({ collection: 'price-changes', data: { item: d.item, list: d.list, part: d.part, oldValue: d.oldValue, newValue: d.newValue, ...(typeof by === 'number' ? { by } : {}) }, depth: 0, overrideAccess: true, req });
      rows.push(row.id);
    }
    const sync = await syncCatalogFromPrices(req.payload, req, after);
    // the numbers live in price-changes (staff-only); the audit trail names what changed and where to find it
    await auditRow(req, 'prices.saved', 'price_list', 'price-list', undefined, {
      changes: diff.map((d) => `${d.item}.${d.list}.${d.part}`),
      priceChanges: rows,
      confirmed: big.length > 0,
      synced: sync,
    });
    if (own) await commitTransaction(req);
    revalidateSiteContent();
    return jsonRes(200, { code: 'SAVED', changes: diff.length, updatedAt: saved.updatedAt ?? null, synced: sync, message: PRICES_V.saved });
  } catch (error) {
    if (own) await killTransaction(req);
    console.error(`[prices] save failed: ${error instanceof Error ? error.name : 'unknown error'}`);
    return jsonRes(500, { code: 'SAVE_FAILED', message: PRICES_V.failed });
  }
}

export const priceEndpoints: Endpoint[] = [{ path: '/prices', method: 'post', handler: savePrices }];
