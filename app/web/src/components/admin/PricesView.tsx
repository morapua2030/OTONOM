import type { AdminViewServerProps } from 'payload';
import { isStaff } from '@otonom/domain';
import { PAGE, pick, PRICES_V } from '@/admin-ui/copy.ts';
import { count, dateTime } from '@/admin-ui/format.ts';
import { PRICE_ITEMS, PRICE_LISTS, PRICE_PARTS, priceTableFrom } from '@/lib/pricing.ts';
import { canEditPrices } from '@/lib/pricing-sync.ts';
import { priceSheetHref } from '@/lib/print-paths.ts';
import { SMART_HOME_PACKAGE_IDS } from '@/lib/smart-home-packages.ts';
import { PricesEditor, type PricesPackage } from './PricesEditor.tsx';
import { NoAccess, StaffShell, staffOf, viewLang } from './shell.tsx';
import s from './staff.module.css';

/**
 * R10 (B) «الأسعار»: the two price lists in one table (edited in place by the people who can publish controllers and
 * packages, read-only for every other staff role), the packages computed from their items, the last 20 changes and the
 * two printable sheets. Staff + MFA only (staffOf); the list and its history are read with the person's own access.
 */
export async function PricesView(props: AdminViewServerProps) {
  const staff = staffOf(props);
  const lang = viewLang(props);
  const t = (k: keyof typeof PRICES_V) => pick(PRICES_V[k], lang);
  const shell = { ...props, title: pick(PAGE.prices.name, lang), subtitle: pick(PAGE.prices.line, lang) };
  if (!staff || !isStaff(staff.role)) return <StaffShell {...shell}><NoAccess need="staff" lang={lang} /></StaffShell>;
  const req = props.initPageResult.req;
  const user = req.user as Parameters<typeof canEditPrices>[0];

  const [list, packages, changes] = await Promise.all([
    req.payload.findGlobal({ slug: 'price-list', depth: 0, overrideAccess: false, req }),
    req.payload.find({ collection: 'catalog-packages', draft: false, where: { _status: { equals: 'published' } }, depth: 0, limit: 20, pagination: false, overrideAccess: true, req }).then((r) => r.docs),
    req.payload.find({ collection: 'price-changes', sort: '-createdAt', limit: 20, depth: 0, overrideAccess: false, req }).then((r) => r.docs),
  ]);
  const byIds = [...new Set(changes.map((c) => (typeof c.by === 'object' && c.by ? c.by.id : c.by)).filter((id): id is number => typeof id === 'number'))];
  const people = byIds.length
    ? new Map((await req.payload.find({ collection: 'users', where: { id: { in: byIds } }, depth: 0, limit: byIds.length, pagination: false, overrideAccess: true, select: { email: true }, req })).docs.map((u) => [u.id, u.email]))
    : new Map<number, string>();

  const rank = (id: string) => (SMART_HOME_PACKAGE_IDS as readonly string[]).indexOf(id);
  const pkgs: PricesPackage[] = [...packages]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || rank(a.packageId) - rank(b.packageId))
    .map((p) => ({
      id: p.packageId,
      name: { ar: p.nameAr, en: p.nameEn },
      items: (p.items ?? []).map((it) => ({ key: it.key, quantity: it.quantity, model: it.model ?? null, name: { ar: it.nameAr, en: it.nameEn } })),
    }));
  const itemName = (v: string) => { const row = PRICE_ITEMS.find((r) => r.key === v); return row ? pick(row.label, lang) : v; };
  const listName = (v: string) => { const row = PRICE_LISTS.find((r) => r.value === v); return row ? pick(row.label, lang) : v; };
  const partName = (v: string) => { const row = PRICE_PARTS.find((r) => r.value === v); return row ? pick(row.label, lang) : v; };
  const sheet = (tier: 'b2c' | 'b2b') => priceSheetHref(tier, lang);

  return (
    <StaffShell {...shell}>
      <div className={s.actions} data-testid="prices-sheets">
        <a className={`${s.btn} ${s.btnSecondary}`} href={sheet('b2c')} target="_blank" rel="noopener noreferrer" data-testid="price-sheet-b2c">
          {t('sheetB2c')} <span className={s.srOnly}>{t('newTab')}</span>
        </a>
        <a className={`${s.btn} ${s.btnSecondary}`} href={sheet('b2b')} target="_blank" rel="noopener noreferrer" data-testid="price-sheet-b2b">
          {t('sheetB2b')} <span className={s.srOnly}>{t('newTab')}</span>
        </a>
      </div>

      <PricesEditor
        lang={lang}
        editable={canEditPrices(user)}
        canEditPackages={staff.can('content.edit')}
        table={priceTableFrom(list as Parameters<typeof priceTableFrom>[0])}
        basis={typeof list?.updatedAt === 'string' ? list.updatedAt : null}
        packages={pkgs}
      />

      <section className={s.section} data-testid="prices-history" aria-labelledby="prices-history-title">
        <h2 id="prices-history-title">{t('history')}</h2>
        {changes.length ? (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <caption className={s.srOnly}>{t('historyCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('when')}</th>
                  <th scope="col">{t('who')}</th>
                  <th scope="col">{t('item')}</th>
                  <th scope="col">{t('list')}</th>
                  <th scope="col">{t('part')}</th>
                  <th scope="col" className={s.num}>{t('change')}</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((c) => {
                  const by = typeof c.by === 'object' && c.by ? c.by.id : c.by;
                  return (
                    <tr key={c.id} data-testid={`price-change-${c.id}`}>
                      <td data-label={t('when')}>{dateTime(c.createdAt, lang)}</td>
                      <td data-label={t('who')}><bdi dir="ltr">{(typeof by === 'number' && people.get(by)) || t('unknownUser')}</bdi></td>
                      <td data-label={t('item')}>{itemName(c.item)}</td>
                      <td data-label={t('list')}>{listName(c.list)}</td>
                      <td data-label={t('part')}>{partName(c.part)}</td>
                      <td data-label={t('change')} className={s.num}><bdi dir="ltr">{count(c.oldValue)} → {count(c.newValue)}</bdi></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={s.muted}>{t('noHistory')}</p>
        )}
      </section>
    </StaffShell>
  );
}
