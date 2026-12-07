'use client';
/**
 * R6 «تابع طلبك»: the progress stepper (اتسجّل ← اتأكد ← اتشحن ← اتسلّم, or a red cancelled state) and the code +
 * mobile form. The result never carries the address, the full mobile or the e-mail (see trackView on the server).
 */
import { useId, useState, type FormEvent } from 'react';
import type { Locale } from '@/lib/i18n.ts';

export type TrackData = {
  code: string;
  cancelled: boolean;
  cancelledAt: string | null;
  steps: Array<{ key: 'NEW' | 'CONFIRMED' | 'SHIPPED' | 'DELIVERED'; state: 'done' | 'current' | 'todo'; at: string | null }>;
  /** a controller line has its model; a package line (R10, team orders) has `kind: 'package'` and its package id */
  items: Array<{ kind?: 'package'; model?: string; packageId?: string | null; qty: number; lineEgp: number }>;
  /** an approved extra discount (R10 D7), present only when there is one */
  discountEgp?: number;
  totalEgp: number;
  deliveryEgp?: number;
  payment: 'cod' | 'vodafone_cash' | 'instapay';
  governorate: string;
  phone: string;
};
export type GovernorateWord = { value: string; ar: string; en: string };

const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);
const egp = (n: number, locale: Locale) => (locale === 'ar' ? `${n.toLocaleString('en-US')} ج.م` : `EGP ${n.toLocaleString('en-US')}`);
/** The status words of «تابع طلبك» (also the status chip on «حسابي», R8): [ar, en]. */
export const STEP_WORDS: Record<TrackData['steps'][number]['key'], [string, string]> = { NEW: ['اتسجّل', 'Placed'], CONFIRMED: ['اتأكد', 'Confirmed'], SHIPPED: ['اتشحن', 'Shipped'], DELIVERED: ['اتسلّم', 'Delivered'] };
export const CANCELLED_WORDS: [string, string] = ['الطلب ده اتلغى', 'This order was cancelled'];
/** A package line's name: «باقة Plus» / "Plus package" (the package names are the same in both languages). */
const packageWords = (id: string | null | undefined, locale: Locale) => {
  const name = id ? id.charAt(0).toUpperCase() + id.slice(1) : '';
  return locale === 'ar' ? `باقة ${name}` : `${name} package`;
};
const PAY_WORDS: Record<TrackData['payment'], [string, string]> = { cod: ['الدفع عند الاستلام', 'Cash on delivery'], vodafone_cash: ['فودافون كاش', 'Vodafone Cash'], instapay: ['إنستاباي', 'InstaPay'] };

/** A date in Cairo time, Latin digits in both languages (as the rest of the site). */
export function cairoTime(iso: string | null, locale: Locale): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
}

export function TrackResult({ data, locale, governorates }: { data: TrackData; locale: Locale; governorates: readonly GovernorateWord[] }) {
  const gov = governorates.find((g) => g.value === data.governorate);
  const L = locale === 'ar' ? 0 : 1;
  return (
    <div className="track-result" data-testid="track-result">
      <p className="track-code">{tx(locale, 'رقم الطلب: ', 'Order code: ')}<bdi dir="ltr" data-testid="track-code">{data.code}</bdi></p>
      {data.cancelled ? (
        <p className="track-cancelled" role="status" data-testid="track-cancelled">
          {CANCELLED_WORDS[L]} {data.cancelledAt ? <span className="track-at">{cairoTime(data.cancelledAt, locale)}</span> : null}
        </p>
      ) : (
        <ol className="track-steps" aria-label={tx(locale, 'حالة الطلب', 'Order progress')} data-testid="track-steps">
          {data.steps.map((s) => (
            <li key={s.key} className={`track-step track-step--${s.state}`} data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined} data-testid={`step-${s.key}`}>
              <span className="track-dot" aria-hidden="true" />
              <span className="track-label">{STEP_WORDS[s.key][L]}</span>
              <span className="track-at">{s.state !== 'todo' ? cairoTime(s.at, locale) : ''}</span>
            </li>
          ))}
        </ol>
      )}
      <ul className="store-lines">
        {data.items.map((i, n) => (
          <li key={`${i.kind ?? 'controller'}-${i.packageId ?? i.model ?? n}`} className="store-line">
            {i.kind === 'package' ? <span>{packageWords(i.packageId, locale)} × {i.qty}</span> : <span dir="ltr">{(i.model ?? '').toUpperCase()} × {i.qty}</span>}
            <span>{egp(i.lineEgp, locale)}</span>
          </li>
        ))}
        {data.discountEgp ? <li className="store-line" data-testid="track-discount"><span>{tx(locale, 'خصم', 'Discount')}</span><span>−{egp(data.discountEgp, locale)}</span></li> : null}
      </ul>
      <dl className="store-summary">
        <dt>{tx(locale, 'الإجمالي', 'Total')}</dt><dd><strong data-testid="track-total">{egp(data.totalEgp, locale)}</strong></dd>
        <dt>{tx(locale, 'طريقة الدفع', 'Payment')}</dt><dd>{PAY_WORDS[data.payment]?.[L] ?? data.payment}</dd>
        <dt>{tx(locale, 'المحافظة', 'Governorate')}</dt><dd>{gov ? (locale === 'ar' ? gov.ar : gov.en) : data.governorate}</dd>
        <dt>{tx(locale, 'الموبايل', 'Mobile')}</dt><dd><bdi dir="ltr" data-testid="track-phone">{data.phone}</bdi></dd>
      </dl>
    </div>
  );
}

/** Code + mobile; one neutral answer when nothing matches. */
export function TrackForm({ locale, governorates, initialCode = '' }: { locale: Locale; governorates: readonly GovernorateWord[]; initialCode?: string }) {
  const id = useId();
  const [data, setData] = useState<TrackData | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setStatus(tx(locale, 'بندوّر…', 'Looking…'));
    const res = await fetch('/api/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: f.get('code'), phone: f.get('phone') }) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.status === 200 && j?.code) { setData(j); setStatus(''); return; }
    setData(null);
    setStatus(res?.status === 429 ? tx(locale, 'محاولات كتير؛ جرّب بعد شوية.', 'Too many tries; please wait a little.') : tx(locale, 'مش لاقيين طلب بالبيانات دي.', 'We could not find an order with these details.'));
  }
  return (
    <>
      <form className="booking-form track-form" onSubmit={submit} noValidate data-testid="track-form">
        <div className="booking-field">
          <label htmlFor={`${id}-code`}>{tx(locale, 'رقم الطلب', 'Order code')}</label>
          <input id={`${id}-code`} name="code" dir="ltr" required maxLength={20} defaultValue={initialCode} placeholder="ORD-2026-XXXXXX" autoCapitalize="characters" />
        </div>
        <div className="booking-field">
          <label htmlFor={`${id}-phone`}>{tx(locale, 'الموبايل اللي طلبت بيه', 'The mobile you ordered with')}</label>
          <input id={`${id}-phone`} name="phone" dir="ltr" inputMode="tel" autoComplete="tel" required maxLength={20} />
        </div>
        <p className="booking-status" role="status" aria-live="polite" data-testid="track-status">{status}</p>
        <button type="submit" className="btn" disabled={busy} aria-busy={busy} data-testid="track-submit">{tx(locale, 'تابع', 'Track')}</button>
      </form>
      {data ? <TrackResult data={data} locale={locale} governorates={governorates} /> : null}
    </>
  );
}
