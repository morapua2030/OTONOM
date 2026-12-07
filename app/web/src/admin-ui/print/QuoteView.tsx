import type { AdminViewServerProps } from 'payload';
import { redirect } from 'next/navigation';
import { PHONE_E164, phoneDisplay } from '@/lib/contact.ts';
import { quoteHref } from '@/lib/print-paths.ts';
import {
  amount, autoPrint, buildQuote, currency, firstParam, orderRef, printAccess, printLang, QUOTE_COPY, STAFF_SIGN_IN,
  type PrintLang, type QuoteContractor, type QuoteOrder,
} from '@/lib/print.ts';
import type { SmartHomePackageId } from '@/lib/smart-home-packages.ts';
import { dateOnly } from '../format.ts';
import { PrintBar } from './PrintBar.tsx';
import { PrintFrame, PrintMessage, Wordmark } from './PrintFrame.tsx';

const E164 = /^\+[1-9]\d{7,14}$/;
type OrderDoc = QuoteOrder & { id: number | string; contractor?: unknown };
const FAILED = { ar: 'مقدرناش نقرا الطلب دلوقتي. جرّب تاني بعد شوية.', en: "We couldn't read the order right now. Try again in a moment." };

/** «72,400 ج.م» / "72,400 EGP": the number never splits from its currency, and a minus stays in front in RTL. */
function Money({ n, lang, minus = false }: { n: number; lang: PrintLang; minus?: boolean }) {
  return (
    <span className="otp-money">
      <bdi dir="ltr">{minus ? '−' : ''}{amount(n)}</bdi> {currency(lang)}
    </span>
  );
}

/**
 * E2 (R10): the printable quote of one order, `/admin/quote?order=<id or code>&lang=ar|en[&print=0]`. Staff with MFA
 * and the orders permission (`leads.read`); otherwise the staff sign-in or a no-access message. The lines and totals
 * are the order's own snapshot (never the live price list); blocked while an extra discount waits for the owner.
 * Headers: src/proxy.ts.
 */
export async function QuoteView(props: AdminViewServerProps) {
  const req = props.initPageResult.req;
  const sp = (props.searchParams ?? {}) as Record<string, unknown>;
  const lang = printLang(firstParam(sp.lang), req.i18n?.language);
  const t = (c: { ar: string; en: string }) => c[lang];
  const access = printAccess(req.user as Parameters<typeof printAccess>[0], 'quote');
  if (access === 'login') redirect(STAFF_SIGN_IN);
  if (access !== 'ok') return <PrintMessage lang={lang} testId="no-access">{t(QUOTE_COPY.denied)}</PrintMessage>;

  const payload = req.payload;
  const as = { user: req.user, overrideAccess: false, depth: 0 } as const;
  const ref = orderRef(firstParam(sp.order));
  let order: OrderDoc | null = null;
  try {
    if (ref && 'id' in ref) order = (await payload.findByID({ collection: 'orders', id: ref.id, disableErrors: true, ...as })) as OrderDoc | null;
    else if (ref) order = ((await payload.find({ collection: 'orders', where: { code: { equals: ref.code } }, limit: 1, pagination: false, ...as })).docs[0] ?? null) as OrderDoc | null;
  } catch {
    return <PrintMessage lang={lang} testId="quote-error">{t(FAILED)}</PrintMessage>;
  }
  if (!order) return <PrintMessage lang={lang} testId="quote-not-found">{t(QUOTE_COPY.notFound)}</PrintMessage>;

  const other: PrintLang = lang === 'ar' ? 'en' : 'ar';
  const back = `/admin/collections/orders/${encodeURIComponent(String(order.id))}`;
  const keep = firstParam(sp.print) === '0' ? '&print=0' : '';
  const links = [
    { href: `${quoteHref(order.id, other)}${keep}`, label: other === 'en' ? 'English' : 'عربي', lang: other, testId: 'quote-other-lang' },
    { href: back, label: t(QUOTE_COPY.back), testId: 'quote-back' },
  ];

  // blocked first: nothing else is read while the discount waits for the owner
  if (order.discountStatus === 'pending') {
    return (
      <PrintFrame lang={lang} bar={<PrintBar label={t(QUOTE_COPY.print)} disabled links={links} />}>
        <div className="otp-print-alert" role="alert" data-testid="quote-blocked">{t(QUOTE_COPY.blocked)}</div>
      </PrintFrame>
    );
  }

  const contractorId = order.contractor && typeof order.contractor === 'object' ? (order.contractor as { id?: number }).id : order.contractor;
  const [contractor, packages, store, contact] = await Promise.all([
    order.customerType === 'contractor' && (typeof contractorId === 'number' || typeof contractorId === 'string')
      ? payload.findByID({ collection: 'contractors', id: contractorId, disableErrors: true, ...as }).catch(() => null)
      : Promise.resolve(null),
    payload.find({ collection: 'catalog-packages', where: { _status: { equals: 'published' } }, draft: false, limit: 20, pagination: false, ...as }).then((r) => r.docs).catch(() => []),
    payload.findGlobal({ slug: 'store-settings', ...as }).catch(() => null),
    payload.findGlobal({ slug: 'contact-settings', draft: false, ...as }).catch(() => null),
  ]);
  const packageNames: Partial<Record<SmartHomePackageId, { ar: string; en: string }>> = {};
  for (const p of packages as Array<{ packageId?: SmartHomePackageId; nameAr?: string; nameEn?: string }>) {
    if (p.packageId && p.nameAr?.trim() && p.nameEn?.trim()) packageNames[p.packageId] = { ar: p.nameAr.trim(), en: p.nameEn.trim() };
  }
  const quote = buildQuote({ order, contractor: contractor as QuoteContractor, packageNames, store: store as Parameters<typeof buildQuote>[0]['store'], lang });
  if (quote.blocked) return null; // unreachable: handled above
  const published = contact && ((contact as { _status?: string })._status ?? 'published') === 'published' ? (contact as { phoneE164?: string }).phoneE164 : null;
  const phone = phoneDisplay(published && E164.test(published) ? published : PHONE_E164);
  const p = quote.party;

  return (
    <PrintFrame lang={lang} bar={<PrintBar label={t(QUOTE_COPY.print)} auto={autoPrint(firstParam(sp.print))} title={`OTONOM-Quote-${quote.code}`} links={links} />}>
      <article className="otp-page otp-page--flow" data-testid="quote">
        <div className="otp-quote">
          <header className="otp-quote__head">
            <Wordmark surface="white" className="otp-quote__logo" />
            <div>
              <h1 className="otp-display otp-quote__title">{t(QUOTE_COPY.title)}</h1>
              <dl className="otp-quote__meta">
                <dt>{t(QUOTE_COPY.code)}</dt>
                <dd data-testid="quote-code"><bdi dir="ltr">{quote.code}</bdi></dd>
                <dt>{t(QUOTE_COPY.date)}</dt>
                <dd data-testid="quote-date">{dateOnly(new Date(), lang)}</dd>
              </dl>
            </div>
          </header>

          <section className="otp-quote__parties">
            <div className="otp-quote__box" data-testid="quote-party">
              <p className="otp-eyebrow">{t(p.kind === 'contractor' ? QUOTE_COPY.contractor : QUOTE_COPY.customer)}</p>
              <dl>
                {p.company ? <><dt>{t(QUOTE_COPY.company)}</dt><dd>{p.company}</dd></> : null}
                {p.contact ? <><dt>{t(p.kind === 'contractor' ? QUOTE_COPY.contact : QUOTE_COPY.name)}</dt><dd>{p.contact}</dd></> : null}
                {p.mobile ? <><dt>{t(QUOTE_COPY.mobile)}</dt><dd><bdi dir="ltr">{phoneDisplay(p.mobile)}</bdi></dd></> : null}
              </dl>
            </div>
            <div className="otp-quote__box otp-quote__box--us">
              <p className="otp-eyebrow">{t(QUOTE_COPY.from)}</p>
              <p className="otp-quote__us">OTONOM</p>
              <dl>
                <dt>{t(QUOTE_COPY.phone)}</dt><dd data-testid="quote-phone"><bdi dir="ltr">{phone}</bdi></dd>
              </dl>
            </div>
          </section>

          <table className="otp-quote__lines">
            <thead>
              <tr>
                <th scope="col" className="otp-quote__item">{t(QUOTE_COPY.item)}</th>
                <th scope="col">{t(QUOTE_COPY.qty)}</th>
                <th scope="col">{t(QUOTE_COPY.unit)}</th>
                <th scope="col">{t(QUOTE_COPY.lineTotal)}</th>
              </tr>
            </thead>
            <tbody>
              {quote.lines.map((l, i) => (
                <tr key={i} data-testid="quote-line" data-kind={l.kind}>
                  <th scope="row" className="otp-quote__item">
                    <bdi>{l.name}</bdi>
                    {l.note ? <span className="otp-quote__note">{l.note}</span> : null}
                  </th>
                  <td>{l.qty}</td>
                  <td><Money n={l.unit} lang={lang} /></td>
                  <td><Money n={l.total} lang={lang} /></td>
                </tr>
              ))}
            </tbody>
          </table>

          <table className="otp-quote__sum">
            <tbody>
              <tr data-testid="quote-subtotal"><th scope="row">{t(QUOTE_COPY.subtotal)}</th><td><Money n={quote.subtotal} lang={lang} /></td></tr>
              {quote.discount ? <tr className="is-discount" data-testid="quote-discount"><th scope="row">{t(QUOTE_COPY.discount)}</th><td><Money n={quote.discount} lang={lang} minus /></td></tr> : null}
              <tr data-testid="quote-delivery"><th scope="row">{t(QUOTE_COPY.delivery)}</th><td>{quote.delivery ? <Money n={quote.delivery} lang={lang} /> : t(QUOTE_COPY.free)}</td></tr>
              <tr className="is-total" data-testid="quote-total"><th scope="row">{t(QUOTE_COPY.total)}</th><td><Money n={quote.total} lang={lang} /></td></tr>
            </tbody>
          </table>

          <div className="otp-quote__after">
            <p>{t(QUOTE_COPY.egp)}</p>
            {quote.validity ? <p className="otp-quote__valid" data-testid="quote-validity">{quote.validity}</p> : null}
          </div>

          {quote.methods.length ? (
            <section className="otp-quote__pay" data-testid="quote-payment">
              <h2>{t(QUOTE_COPY.payment)}</h2>
              <ul>
                {quote.methods.map((m) => <li key={m.value}>{m.label}{m.detail ? <>: <bdi dir="ltr">{m.detail}</bdi></> : null}</li>)}
              </ul>
            </section>
          ) : null}

          <footer className="otp-foot">
            <span>{t(QUOTE_COPY.questions)} <bdi dir="ltr">{phone}</bdi></span>
            <span>OTONOM</span>
          </footer>
        </div>
      </article>
    </PrintFrame>
  );
}
