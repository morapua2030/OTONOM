import type { AdminViewServerProps } from 'payload';
import { redirect } from 'next/navigation';
import { channels } from '@/lib/count.ts';
import { PRICE_ITEMS, priceTableFrom, type PriceList } from '@/lib/pricing.ts';
import { priceSheetHref } from '@/lib/print-paths.ts';
import {
  amount, autoPrint, buildPriceSheet, builtInSheetPackages, currency, fill, firstParam, lastUpdated, MODEL_CHANNELS, printAccess, printLang, SHEET_COPY,
  sheetPackagesFrom, sheetTier, STAFF_SIGN_IN, tierLabel, type PrintLang, type PriceSheet,
} from '@/lib/print.ts';
import { dateOnly } from '../format.ts';
import { PrintBar } from './PrintBar.tsx';
import { PrintFrame, PrintMessage, Wordmark } from './PrintFrame.tsx';

type Copy = { ar: string; en: string };
const CARD = ['navy', 'ice', 'white'] as const;
const TIER_SHEET: Record<PriceList, Copy> = { b2c: { ar: 'شيت أسعار العملاء', en: 'Customer price sheet' }, b2b: { ar: 'شيت أسعار المقاولين', en: 'Contractor price sheet' } };
const DENIED: Copy = { ar: 'الصفحة دي لفريق OTONOM بس.', en: 'This page is for the OTONOM team only.' };
const FAILED: Copy = { ar: 'مقدرناش نقرا الأسعار دلوقتي. جرّب تاني بعد شوية.', en: "We couldn't read the prices right now. Try again in a moment." };

function Check() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/**
 * E1 (R10): the printable price sheet of one list, `/admin/price-sheet?tier=b2c|b2b&lang=ar|en[&print=0]`. Any staff
 * member with MFA; otherwise the staff sign-in. Built from the database now: the `price-list` global (this list's
 * numbers only) and the published packages; «آخر تحديث» is the newest price change. Two A4 pages like the official
 * sheets; the print dialog opens once by itself (unless `print=0` or a price is still 0). Headers: src/proxy.ts.
 */
export async function PriceSheetView(props: AdminViewServerProps) {
  const req = props.initPageResult.req;
  const sp = (props.searchParams ?? {}) as Record<string, unknown>;
  const lang = printLang(firstParam(sp.lang), req.i18n?.language);
  const tier = sheetTier(firstParam(sp.tier));
  const access = printAccess(req.user as Parameters<typeof printAccess>[0], 'sheet');
  if (access === 'login') redirect(STAFF_SIGN_IN);
  if (access !== 'ok') return <PrintMessage lang={lang} testId="no-access">{DENIED[lang]}</PrintMessage>;

  const payload = req.payload;
  const as = { user: req.user, overrideAccess: false, depth: 0 } as const;
  let sheet: PriceSheet;
  try {
    const [list, change, published] = await Promise.all([
      payload.findGlobal({ slug: 'price-list', ...as }),
      payload.find({ collection: 'price-changes', sort: '-createdAt', limit: 1, pagination: false, ...as }),
      payload.find({ collection: 'catalog-packages', where: { _status: { equals: 'published' } }, draft: false, limit: 20, pagination: false, ...as }),
    ]);
    const packages = sheetPackagesFrom(published.docs as unknown as Array<Record<string, unknown>>) ?? builtInSheetPackages();
    sheet = buildPriceSheet({
      table: priceTableFrom(list as unknown as Parameters<typeof priceTableFrom>[0]),
      packages,
      tier,
      lang,
      updatedAt: lastUpdated(change.docs[0]?.createdAt, (list as { updatedAt?: string | null }).updatedAt),
    });
  } catch (error) {
    const unpriced = error instanceof Error && error.message === 'PACKAGE_ITEM_UNPRICED';
    return <PrintMessage lang={lang} testId="sheet-error">{unpriced ? SHEET_COPY.unpriced[lang] : FAILED[lang]}</PrintMessage>;
  }

  const t = (c: Copy) => c[lang];
  const TIER = tierLabel(tier);
  const other: PrintLang = lang === 'ar' ? 'en' : 'ar';
  const otherTier: PriceList = tier === 'b2c' ? 'b2b' : 'b2c';
  const keep = firstParam(sp.print) === '0' ? '&print=0' : '';
  const missing = sheet.missing.map((k) => PRICE_ITEMS.find((i) => i.key === k)!.label[lang]);
  const updated = sheet.updatedAt ? dateOnly(sheet.updatedAt, lang) : '—';
  const footer = fill(t(SHEET_COPY.footer), { tier: TIER });
  const cur = currency(lang);
  const models = sheet.packageModels.map((m) => `${m.toUpperCase()} (${channels(MODEL_CHANNELS[m], lang)})`).join(' / ');
  const controllersNote = [models ? fill(t(SHEET_COPY.controllersIn), { models }) : '', t(SHEET_COPY.controllerAlone)].filter(Boolean).join(' ');

  const bar = (
    <PrintBar
      label={t(SHEET_COPY.print)}
      auto={autoPrint(firstParam(sp.print)) && !missing.length}
      title={`OTONOM-Packages-${TIER}${lang === 'ar' ? '-AR' : ''}`}
      links={[
        { href: `${priceSheetHref(tier, other)}${keep}`, label: other === 'en' ? 'English' : 'عربي', lang: other, testId: 'sheet-other-lang' },
        { href: `${priceSheetHref(otherTier, lang)}${keep}`, label: t(TIER_SHEET[otherTier]), testId: 'sheet-other-tier' },
      ]}
    />
  );

  return (
    <PrintFrame lang={lang} bar={bar} testId={`price-sheet-${tier}`}>
      {missing.length ? <div className="otp-print-alert" role="alert" data-testid="sheet-missing">{fill(t(SHEET_COPY.missing), { items: missing.join('، ') })}</div> : null}

      {/* page 1: the three packages */}
      <section className="otp-page otp-page--fixed" data-testid="sheet-page-1">
        <header className="otp-hero">
          <Wordmark surface="navy" className="otp-hero__logo" />
          <p className="otp-eyebrow">{fill(t(SHEET_COPY.brand), { tier: TIER })}</p>
          <h1 className="otp-display otp-hero__title">
            {t(SHEET_COPY.titleStart)} <span className="otp-hero__mark">{t(SHEET_COPY.titleMark)}</span>
          </h1>
          <p className="otp-hero__sub">{t(SHEET_COPY.sub[tier])}</p>
        </header>
        <div className="otp-cover__body">
          <p className="otp-eyebrow">{t(SHEET_COPY.choose)}</p>
          <h2 className="otp-display otp-cover__title">{sheet.packages.length === 3 ? t(SHEET_COPY.three) : t(SHEET_COPY.packagesTitle)}</h2>
          <div className="otp-cards">
            {sheet.packages.map((p, i) => (
              <article key={p.id} className={`otp-card otp-card--${CARD[i % CARD.length]}`} data-testid={`sheet-package-${p.id}`}>
                <p className="otp-eyebrow"><bdi>{p.index}</bdi> / {p.name}</p>
                <h3 className="otp-display otp-card__title">
                  {lang === 'ar' ? <><span>{t(SHEET_COPY.packageWord)}</span><span>{p.name}</span></> : <><span>{p.name}</span><span>{t(SHEET_COPY.packageWord)}</span></>}
                </h3>
                <p className="otp-card__price">
                  <span className="otp-num" data-testid={`sheet-package-total-${p.id}`}>{amount(p.total)}</span>
                  <span className="otp-cur">{cur}</span>
                </p>
                <ul className="otp-card__items">
                  {p.items.map((it) => (
                    <li key={it.key} className={it.qty ? 'otp-card__item' : 'otp-card__item is-out'}>
                      <span className="otp-check">{it.qty ? <Check /> : null}</span>
                      <span className="otp-card__name">{it.name}{it.qty ? null : <span className="otp-sr"> ({t(SHEET_COPY.notIncluded)})</span>}</span>
                      {it.qty ? <bdi className="otp-card__qty" dir="ltr">×{it.qty}</bdi> : <span />}
                    </li>
                  ))}
                </ul>
                <p className="otp-card__foot">{t(SHEET_COPY.includes)}</p>
              </article>
            ))}
          </div>
        </div>
        <footer className="otp-foot">
          <span>{footer}</span>
          <span className="otp-foot__updated" data-testid="sheet-updated">{t(SHEET_COPY.updated)}: {updated}</span>
          <span>1</span>
        </footer>
      </section>

      {/* page 2: how each price is built, and the controllers sold alone */}
      <section className="otp-page otp-page--fixed" data-testid="sheet-page-2">
        <div className="otp-breakdown">
          <p className="otp-eyebrow">{fill(t(SHEET_COPY.breakdown), { tier: TIER })}</p>
          <h2 className="otp-display otp-breakdown__title">{t(SHEET_COPY.howTitle)}</h2>
          <p className="otp-breakdown__line">{t(SHEET_COPY.howLine)}</p>
          <div className="otp-table-wrap">
            <table className="otp-table">
              <thead>
                <tr>
                  <th scope="col" className="otp-table__item">{t(SHEET_COPY.item)}</th>
                  <th scope="col">{t(SHEET_COPY.unit)}</th>
                  <th scope="col">{t(SHEET_COPY.install)}</th>
                  {sheet.packages.map((p, i) => <th key={p.id} scope="col" className={i === 0 ? 'is-pkg is-first' : 'is-pkg'}>{p.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => (
                  <tr key={r.key} data-testid={`sheet-item-${r.key}`}>
                    <th scope="row" className="otp-table__item">
                      <span className="otp-table__itemcell">
                        {/* eslint-disable-next-line @next/next/no-img-element -- print: the same public product photo, loaded before the dialog opens */}
                        <span className="otp-thumb"><img src={r.photo} alt="" width={120} height={120} /></span>
                        <span>{r.name}</span>
                      </span>
                    </th>
                    <td className="is-unit">{amount(r.unit)}</td>
                    <td className="is-muted">{r.install ? amount(r.install) : <span className="otp-dash" aria-label="0">—</span>}</td>
                    {r.cells.map((c, i) => (
                      <td key={sheet.packages[i]!.id} className={i === 0 ? 'otp-cell is-first' : 'otp-cell'}>
                        {c ? <><strong>{amount(c.amount)}</strong><small><bdi dir="ltr">×{c.qty}</bdi></small></> : <span className="otp-dash">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={3}>{t(SHEET_COPY.packageTotal)}</th>
                  {sheet.packages.map((p, i) => (
                    <td key={p.id} className={i === 0 ? 'is-first' : undefined} data-testid={`sheet-breakdown-total-${p.id}`}>
                      <span className="otp-num">{amount(p.total)}</span>
                      <span className="otp-cur">{cur}</span>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="otp-ctrls__head">
            <h3 className="otp-display otp-ctrls__title">{t(SHEET_COPY.controllers)}</h3>
            <span className="otp-eyebrow">{fill(t(SHEET_COPY.perUnit), { tier: TIER })}</span>
          </div>
          <div className="otp-ctrls">
            {sheet.controllers.map((c) => (
              <article key={c.key} className="otp-ctrl" data-testid={`sheet-controller-${c.key}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- print: the same public product photo, loaded before the dialog opens */}
                <div className="otp-ctrl__photo"><img src={c.photo} alt={`OTONOM ${c.model.toUpperCase()}`} width={400} height={400} /></div>
                <p className="otp-eyebrow"><bdi dir="ltr">{c.model.toUpperCase()}</bdi> · {channels(c.channels, lang)}</p>
                <p className="otp-ctrl__price">
                  <span className="otp-num">{amount(c.unit)}</span>
                  <span className="otp-cur">{cur}</span>
                </p>
              </article>
            ))}
          </div>
          <p className="otp-ctrls__note">{controllersNote}</p>
        </div>
        <footer className="otp-foot">
          <span>{footer}</span>
          <span className="otp-foot__updated">{t(SHEET_COPY.updated)}: {updated}</span>
          <span>2</span>
        </footer>
      </section>
    </PrintFrame>
  );
}
