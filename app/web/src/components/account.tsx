'use client';
/**
 * R6 optional customer account, client side: sign in with a 6-digit e-mail code or Google (no passwords), saved
 * delivery details, sign out and delete. The session is an httpOnly cookie set by /api/customer/*; nothing here reads it.
 * R8 (owner 2026-11-30): the signed-in «حسابي» layout (account card, order cards, inline delete confirm); same data logic.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import { CANCELLED_WORDS, cairoTime, STEP_WORDS, type GovernorateWord, type TrackData } from './track.tsx';

const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);
const post = (url: string, data: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).catch(() => null);

/** E-mail → code → signed in. `claim` (thank-you page) links the order just placed. */
export function CustomerLogin({ locale, google, claim, next = 'account', onDone }: { locale: Locale; google: boolean; claim?: string; next?: 'account' | 'checkout' | 'stay'; onDone?: () => void }) {
  const id = useId();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const done = () => {
    if (onDone) onDone();
    else window.location.assign(next === 'checkout' ? `/${locale}/checkout` : `/${locale}/account`);
  };
  async function sendCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email') ?? '');
    setBusy(true);
    const res = await post('/api/customer/code', { email, claim, locale });
    setBusy(false);
    if (res?.status === 200) { setStep('code'); setStatus(tx(locale, 'لو الإيميل صح هيوصلك كود من 6 أرقام.', 'If the e-mail is right, a 6-digit code is on its way.')); return; }
    setStatus(res?.status === 422 ? tx(locale, 'اكتب إيميل صحيح.', 'Enter a valid e-mail.') : res?.status === 429 ? tx(locale, 'محاولات كتير؛ جرّب بعد شوية.', 'Too many tries; please wait a little.') : tx(locale, 'حصلت مشكلة؛ جرّب تاني.', 'Something went wrong; try again.'));
  }
  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '').trim();
    setBusy(true);
    const res = await post('/api/customer/verify', { code, claim });
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.status === 200) { setStatus(tx(locale, 'دخلت.', 'You are signed in.')); done(); return; }
    setStatus(j?.code === 'WRONG_CODE' ? tx(locale, 'الكود مش صح.', 'That code is not right.') : tx(locale, 'الكود خلص؛ اطلب كود جديد.', 'The code expired; ask for a new one.'));
    if (j?.code !== 'WRONG_CODE') setStep('email');
  }
  const googleHref = `/api/customer/google/start?locale=${locale}&next=${next === 'checkout' ? 'checkout' : 'account'}${claim ? `&claim=${encodeURIComponent(claim)}` : ''}`;
  return (
    <div className="account-login" data-testid="customer-login">
      {google ? <a className="btn secondary account-google" href={googleHref} data-testid="login-google">{tx(locale, 'ادخل بجوجل', 'Continue with Google')}</a> : null}
      {step === 'email' ? (
        <form className="booking-form" onSubmit={sendCode} noValidate data-testid="login-email-form">
          <div className="booking-field">
            <label htmlFor={`${id}-email`}>{tx(locale, 'الإيميل', 'E-mail')}</label>
            <input id={`${id}-email`} name="email" type="email" dir="ltr" autoComplete="email" required maxLength={120} data-testid="login-email" />
          </div>
          <button type="submit" className="btn" disabled={busy} data-testid="login-send">{tx(locale, 'ابعتلي كود', 'Send me a code')}</button>
        </form>
      ) : (
        <form className="booking-form" onSubmit={verify} noValidate data-testid="login-code-form">
          <div className="booking-field">
            <label htmlFor={`${id}-code`}>{tx(locale, 'الكود (6 أرقام)', 'Code (6 digits)')}</label>
            <input id={`${id}-code`} name="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required data-testid="login-code" />
          </div>
          <button type="submit" className="btn" disabled={busy} data-testid="login-verify">{tx(locale, 'ادخل', 'Sign in')}</button>
        </form>
      )}
      <p className="booking-status" role="status" aria-live="polite" data-testid="login-status">{status}</p>
    </div>
  );
}

export type Profile = { email: string; name: string; phone: string; governorate: string; area: string; address: string };
/** One order card on «حسابي», prepared on the server: the total already in EGP words and the signed «تابع طلبك» link. */
export type AccountOrder = { id: string; code: string; at: string; status: TrackData['steps'][number]['key'] | 'CANCELLED'; total: string; track: string };

/** The status chip: the same words as «تابع طلبك». */
export const orderStatusWord = (status: AccountOrder['status'], locale: Locale) => (status === 'CANCELLED' ? CANCELLED_WORDS : STEP_WORDS[status] ?? STEP_WORDS.NEW)[locale === 'ar' ? 0 : 1];

/** «حسابي» signed in: the account card, my orders, saved details (used to prefill checkout), sign out, delete. */
export function AccountPanel({ locale, title, profile, orders, governorates }: { locale: Locale; title: string; profile: Profile; orders: readonly AccountOrder[]; governorates: readonly GovernorateWord[] }) {
  const id = useId();
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteOpen = useRef<HTMLButtonElement>(null);
  const deletePanel = useRef<HTMLDivElement>(null);
  // The confirm panel takes the focus when it opens (its question is read first); «لأ، رجوع» gives it back to the link.
  useEffect(() => { if (confirmDelete) deletePanel.current?.focus(); }, [confirmDelete]);
  const cancelDelete = () => { setConfirmDelete(false); deleteOpen.current?.focus(); };
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = await post('/api/customer/profile', Object.fromEntries(new FormData(e.currentTarget).entries()));
    setStatus(res?.status === 200 ? tx(locale, 'اتحفظ.', 'Saved.') : res?.status === 422 ? tx(locale, 'راجع الموبايل والمحافظة.', 'Check the mobile and governorate.') : tx(locale, 'حصلت مشكلة؛ جرّب تاني.', 'Something went wrong; try again.'));
  }
  const out = async (url: string) => { await post(url, {}); window.location.assign(`/${locale}`); };
  const field = (name: keyof Profile, ar: string, en: string, extra: Record<string, unknown> = {}) => (
    <div className="booking-field">
      <label htmlFor={`${id}-${name}`}>{tx(locale, ar, en)}</label>
      <input id={`${id}-${name}`} name={name} defaultValue={profile[name]} {...extra} />
    </div>
  );
  return (
    <div className="acct" data-testid="account-panel">
      <div className="acct-top">
        <div className="acct-head">
          <h1>{title}</h1>
          <button type="button" className="btn secondary acct-logout" onClick={() => out('/api/customer/logout')} data-testid="account-logout">{tx(locale, 'اخرج', 'Log out')}</button>
        </div>
        <div className="acct-card">
          <span className="acct-avatar" aria-hidden="true">{profile.email.charAt(0)}</span>
          <div className="acct-who">
            <p className="acct-muted">{tx(locale, 'داخل بالإيميل', 'Signed in as')}</p>
            <p className="acct-email"><bdi dir="ltr" data-testid="account-email">{profile.email}</bdi></p>
          </div>
        </div>
      </div>

      <section className="acct-group" aria-labelledby={`${id}-orders`}>
        <h2 className="acct-h2" id={`${id}-orders`}>{tx(locale, 'طلباتي', 'My orders')}</h2>
        {orders.length ? (
          <ul className="acct-orders" data-testid="account-orders">
            {orders.map((o, i) => (
              <li key={o.id} className="acct-order" data-testid="account-order">
                <div className="acct-order-row">
                  <bdi dir="ltr" className="acct-order-code" id={`${id}-o${i}`} data-testid="account-order-code">{o.code}</bdi>
                  <span className="v2-pill acct-chip" data-status={o.status} data-testid="account-order-status">{orderStatusWord(o.status, locale)}</span>
                </div>
                <time className="acct-muted" dateTime={o.at} suppressHydrationWarning>{cairoTime(o.at, locale)}</time>
                <div className="acct-order-row">
                  <p className="acct-order-total">{tx(locale, 'الإجمالي', 'Total')} <strong>{o.total}</strong></p>
                  <a className="acct-order-track" href={o.track} aria-describedby={`${id}-o${i}`} data-testid="account-order-track">{tx(locale, 'تابع الطلب', 'Track order')}</a>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="acct-empty" data-testid="account-orders-empty">
            <p>{tx(locale, 'لسه مفيش طلبات على الحساب ده.', 'No orders on this account yet.')}</p>
            <a className="btn" href={`/${locale}/products`}>{tx(locale, 'شوف الكنترولرات', 'See the controllers')}</a>
          </div>
        )}
      </section>

      <form className="booking-form acct-form" onSubmit={save} noValidate aria-labelledby={`${id}-details`} data-testid="profile-form">
        <div className="acct-group-head">
          <h2 className="acct-h2" id={`${id}-details`}>{tx(locale, 'بيانات التوصيل', 'Delivery details')}</h2>
          <p className="acct-muted">{tx(locale, 'بنكتبها لك في الطلب الجاي علشان متكتبهاش تاني.', "We fill them in for your next order, so you don't type them again.")}</p>
        </div>
        {field('name', 'الاسم', 'Name', { autoComplete: 'name', maxLength: 60 })}
        {field('phone', 'الموبايل', 'Mobile', { autoComplete: 'tel', inputMode: 'tel', dir: 'ltr', maxLength: 20 })}
        <div className="booking-field">
          <label htmlFor={`${id}-governorate`}>{tx(locale, 'المحافظة', 'Governorate')}</label>
          <select id={`${id}-governorate`} name="governorate" defaultValue={profile.governorate}>
            <option value="">{tx(locale, 'اختار', 'Choose')}</option>
            {governorates.map((g) => <option key={g.value} value={g.value}>{locale === 'ar' ? g.ar : g.en}</option>)}
          </select>
        </div>
        {field('area', 'المنطقة', 'Area', { maxLength: 80 })}
        {field('address', 'العنوان', 'Address', { maxLength: 300 })}
        <div className="acct-save">
          <button type="submit" className="btn booking-submit" data-testid="account-save">{tx(locale, 'احفظ', 'Save')}</button>
          <p className="booking-status" role="status" aria-live="polite" data-testid="profile-status">{status}</p>
        </div>
      </form>

      <div className="acct-delete">
        <button
          ref={deleteOpen} type="button" className="acct-delete-open" aria-expanded={confirmDelete} aria-controls={`${id}-delete`}
          onClick={() => setConfirmDelete((v) => !v)} data-testid="account-delete-open"
        >
          {tx(locale, 'امسح حسابي', 'Delete my account')}
        </button>
        <p className="acct-muted">{tx(locale, 'هنطلب منك تأكيد الأول.', "We'll ask you to confirm first.")}</p>
        <div
          ref={deletePanel} id={`${id}-delete`} className="acct-delete-panel" role="group" aria-labelledby={`${id}-delete-q`} tabIndex={-1} hidden={!confirmDelete}
          onKeyDown={(e) => { if (e.key === 'Escape') cancelDelete(); }} data-testid="account-delete-panel"
        >
          <p id={`${id}-delete-q`}>{tx(locale, 'متأكد إنك عايز تمسح حسابك؟ طلباتك بتفضل عندنا.', 'Delete your account? Your orders stay with us.')}</p>
          <div className="acct-delete-actions">
            <button type="button" className="btn secondary acct-delete-confirm" onClick={() => out('/api/customer/delete')} data-testid="account-delete-confirm">{tx(locale, 'امسح الحساب', 'Delete account')}</button>
            <button type="button" className="btn secondary" onClick={cancelDelete} data-testid="account-delete-cancel">{tx(locale, 'لأ، رجوع', 'No, go back')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
