'use client';
/**
 * R6 optional customer account, client side: sign in with a 6-digit e-mail code or Google (no passwords), saved
 * delivery details, sign out and delete. The session is an httpOnly cookie set by /api/customer/*; nothing here reads it.
 */
import { useId, useState, type FormEvent } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import type { GovernorateWord } from './track.tsx';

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

/** «حسابي»: saved details (used to prefill checkout), sign out, delete. */
export function AccountPanel({ locale, profile, governorates }: { locale: Locale; profile: Profile; governorates: readonly GovernorateWord[] }) {
  const id = useId();
  const [status, setStatus] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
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
    <div className="account-panel" data-testid="account-panel">
      <p>{tx(locale, 'داخل بـ ', 'Signed in as ')}<bdi dir="ltr" data-testid="account-email">{profile.email}</bdi></p>
      <form className="booking-form" onSubmit={save} noValidate data-testid="profile-form">
        <h2>{tx(locale, 'بيانات التوصيل', 'Delivery details')}</h2>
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
        <p className="booking-status" role="status" aria-live="polite" data-testid="profile-status">{status}</p>
        <button type="submit" className="btn" data-testid="profile-save">{tx(locale, 'احفظ', 'Save')}</button>
      </form>
      <div className="account-actions">
        <button type="button" className="btn secondary" onClick={() => out('/api/customer/logout')} data-testid="account-logout">{tx(locale, 'اخرج', 'Sign out')}</button>
        {confirmDelete ? (
          <span role="alert">
            {tx(locale, 'متأكد؟ الحساب هيتمسح، والطلبات بتفضل عندنا من غير ما تتربط بيك. ', 'Sure? The account is deleted; your orders stay with us, unlinked. ')}
            <button type="button" className="btn secondary account-delete" onClick={() => out('/api/customer/delete')} data-testid="account-delete-confirm">{tx(locale, 'أيوه، امسح', 'Yes, delete')}</button>
          </span>
        ) : (
          <button type="button" className="btn secondary account-delete" onClick={() => setConfirmDelete(true)} data-testid="account-delete">{tx(locale, 'امسح حسابي', 'Delete my account')}</button>
        )}
      </div>
    </div>
  );
}
