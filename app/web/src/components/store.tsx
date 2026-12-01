'use client';
/**
 * R5 simple store, client side: the cart lives in this browser (localStorage) and only holds model + quantity. Every
 * price, fee and total shown here comes from the server page props; the order API recomputes them anyway.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import Image from 'next/image';
import type { Locale } from '@/lib/i18n.ts';
import { PRODUCTS } from '@/lib/products.ts';
import { validateOrder } from '@/lib/store.ts';
import { fieldMessage, ORDER_MIN_WAIT_MS, firstInvalid, orderWaitMs, visibleErrors, type CheckoutField } from '@/lib/checkout-form.ts';
import { CustomerLogin } from './account.tsx';
import { Bidi } from './bidi.tsx';
import { countText, type CountNoun } from '@/lib/count.ts';

type Model = '4r' | '6r' | '16r';
type Cart = Partial<Record<Model, number>>;
const KEY = 'otonom-cart-v1';
const EVENT = 'otonom-cart';
const MODELS: Model[] = ['16r', '4r', '6r'];
const MAX_QTY = 20;
/** R9 (D3): «1 قطعة · 2 قطعتين · 3–10 قطع · 11+ قطعة» in the header cart label, through the one counting helper. */
const PIECE: CountNoun = { ar: { one: 'قطعة', two: 'قطعتين', few: 'قطع', many: 'قطعة' }, en: { one: 'item', other: 'items' } };
const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);
const egp = (n: number, locale: Locale) => (locale === 'ar' ? `${n.toLocaleString('en-US')} ج.م` : `EGP ${n.toLocaleString('en-US')}`);

function readCart(): Cart {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    const out: Cart = {};
    for (const m of MODELS) if (Number.isInteger(raw?.[m]) && raw[m] > 0) out[m] = Math.min(raw[m], MAX_QTY);
    return out;
  } catch {
    return {};
  }
}
function writeCart(c: Cart) {
  try { window.localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode: the cart lives for this page only */ }
  window.dispatchEvent(new Event(EVENT));
}
function useCart(): [Cart, (c: Cart) => void] {
  const [cart, setCart] = useState<Cart>({});
  useEffect(() => {
    const sync = () => setCart(readCart());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  return [cart, (c) => { setCart(c); writeCart(c); }];
}
const count = (c: Cart) => MODELS.reduce((s, m) => s + (c[m] ?? 0), 0);

/** R6 «افتكر بياناتي»: delivery details in this browser only (never the note); every access survives private mode. */
const ME_KEY = 'otonom-me-v1';
export const ME_FIELDS = ['name', 'phone', 'email', 'governorate', 'area', 'address'] as const;
type Me = Partial<Record<(typeof ME_FIELDS)[number], string>>;
function readMe(): Me | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(ME_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return null;
    const out: Me = {};
    for (const f of ME_FIELDS) if (typeof raw[f] === 'string') out[f] = raw[f].slice(0, 300);
    return out;
  } catch {
    return null;
  }
}
function writeMe(me: Me | null) {
  try {
    if (me) window.localStorage.setItem(ME_KEY, JSON.stringify(me));
    else window.localStorage.removeItem(ME_KEY);
  } catch { /* private mode: nothing is remembered */ }
}

export type StorePrices = Record<Model, { priceEgp: number | null; available: boolean }>;

/** «ضيف للسلة» on a product; an unavailable board shows «مش متاح دلوقتي» and no button. */
export function AddToCart({ locale, model, available }: { locale: Locale; model: Model; available: boolean }) {
  const [cart, setCart] = useCart();
  const [added, setAdded] = useState(false);
  if (!available) return <span className="v2-pill" data-testid={`unavailable-${model}`}>{tx(locale, 'مش متاح دلوقتي', 'Not available now')}</span>;
  return (
    <>
      <button type="button" className="btn" data-testid={`add-${model}`} onClick={() => { setCart({ ...cart, [model]: Math.min((cart[model] ?? 0) + 1, MAX_QTY) }); setAdded(true); }}>
        {tx(locale, 'ضيف للسلة', 'Add to cart')}
      </button>
      {added ? <a className="btn secondary" href={`/${locale}/cart`} data-testid="go-cart" role="status">{tx(locale, 'اتضاف — روح للسلة', 'Added — go to cart')}</a> : null}
    </>
  );
}

/** Header cart link with the number of boards. */
export function CartLink({ locale }: { locale: Locale }) {
  const [cart] = useCart();
  const n = count(cart);
  return (
    <a className="btn btn-sm secondary header-cart" href={`/${locale}/cart`} data-testid="header-cart" aria-label={tx(locale, `السلة، ${countText(n, PIECE, 'ar')}`, `Cart, ${countText(n, PIECE, 'en')}`)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg> <bdi dir="ltr">{n}</bdi>
    </a>
  );
}

const PHOTO = Object.fromEntries(PRODUCTS.map((p) => [p.model, p.image])) as Partial<Record<Model, string>>;

function Lines({ locale, cart, prices, setCart }: { locale: Locale; cart: Cart; prices: StorePrices; setCart?: (c: Cart) => void }) {
  const rows = MODELS.filter((m) => cart[m]);
  return (
    <ul className="store-lines" data-testid="cart-lines">
      {rows.map((m) => {
        const p = prices[m];
        const ok = p.available && typeof p.priceEgp === 'number';
        return (
          <li key={m} className="store-line" data-testid={`line-${m}`}>
            {/* R9 F4: a small product photo (decorative: the name is right next to it) and the name links to the product */}
            <a className="store-line-product" href={`/${locale}/products/${m}`} data-testid={`line-link-${m}`}>
              {PHOTO[m] ? <Image className="store-line-photo" src={PHOTO[m]} alt="" width={1254} height={1254} sizes="56px" data-testid={`line-photo-${m}`} /> : null}
              <span className="store-line-name" dir="ltr">{m.toUpperCase()}</span>
            </a>
            {setCart ? (
              <span className="store-qty">
                <button type="button" className="btn btn-sm secondary" aria-label={tx(locale, 'قلّل', 'Less')} onClick={() => setCart({ ...cart, [m]: Math.max(1, (cart[m] ?? 1) - 1) })}>−</button>
                <bdi dir="ltr" data-testid={`qty-${m}`}>{cart[m]}</bdi>
                <button type="button" className="btn btn-sm secondary" aria-label={tx(locale, 'زوّد', 'More')} onClick={() => setCart({ ...cart, [m]: Math.min(MAX_QTY, (cart[m] ?? 0) + 1) })}>+</button>
                <button type="button" className="btn btn-sm secondary" data-testid={`remove-${m}`} onClick={() => { const c = { ...cart }; delete c[m]; setCart(c); }}>{tx(locale, 'شيل', 'Remove')}</button>
              </span>
            ) : <bdi dir="ltr">× {cart[m]}</bdi>}
            <span className="store-line-price">{ok ? egp((p.priceEgp as number) * (cart[m] ?? 0), locale) : tx(locale, 'مش متاح دلوقتي', 'Not available now')}</span>
          </li>
        );
      })}
    </ul>
  );
}

const subtotalOf = (cart: Cart, prices: StorePrices) => MODELS.reduce((s, m) => s + (prices[m].available && prices[m].priceEgp ? (prices[m].priceEgp as number) * (cart[m] ?? 0) : 0), 0);

/** The cart page: change quantity, remove, subtotal, then checkout. */
export function CartView({ locale, prices }: { locale: Locale; prices: StorePrices }) {
  const [cart, setCart] = useCart();
  if (!count(cart)) return <p data-testid="cart-empty">{tx(locale, 'السلة فاضية.', 'Your cart is empty.')} <a href={`/${locale}/products`}>{tx(locale, 'شوف الكنترولرات', 'See the controllers')}</a></p>;
  const blocked = MODELS.some((m) => cart[m] && !prices[m].available);
  return (
    <div className="store-cart">
      <Lines locale={locale} cart={cart} prices={prices} setCart={setCart} />
      <p className="store-total">{tx(locale, 'المنتجات: ', 'Subtotal: ')}<strong data-testid="cart-subtotal">{egp(subtotalOf(cart, prices), locale)}</strong></p>
      <div className="store-cart-actions">
        {blocked ? <p role="alert">{tx(locale, 'شيل الكنترولر اللي مش متاح علشان تكمّل.', 'Remove the unavailable controller to continue.')}</p> : <a className="btn" href={`/${locale}/checkout`} data-testid="to-checkout">{tx(locale, 'كمّل الطلب', 'Checkout')}</a>}
        <a className="btn secondary" href={`/${locale}/products`} data-testid="continue-shopping">{tx(locale, 'كمّل تسوّق', 'Continue shopping')}</a>
      </div>
    </div>
  );
}

type Governorate = { value: string; ar: string; en: string };
type Methods = Record<'cod' | 'vodafone_cash' | 'instapay', boolean>;
type Receipt = { code: string; items: Array<{ model: Model; qty: number; lineEgp: number }>; subtotalEgp: number; deliveryEgp: number; totalEgp: number; payment: keyof Methods; vodafoneNumber?: string | null; instapayHandle?: string | null; trackUrl?: string; claim?: string };
const METHOD_WORDS: Record<keyof Methods, [string, string]> = { cod: ['الدفع عند الاستلام', 'Cash on delivery'], vodafone_cash: ['فودافون كاش', 'Vodafone Cash'], instapay: ['إنستاباي', 'InstaPay'] };

/** Checkout: the form, the server-priced summary, then the thank-you with the order code. */
export function CheckoutForm(props: {
  locale: Locale; prices: StorePrices; governorates: readonly Governorate[]; fees: Record<string, number>; freeDelivery: boolean; methods: Methods;
  token: string; privacyHref: string; returnsHref: string;
  /** R6: accounts open, Google configured, and the signed-in customer (with saved details) if any */
  accounts?: boolean; google?: boolean; signedIn?: { email: string } | null; profile?: Me | null;
}) {
  const { locale, prices } = props;
  const [remember, setRemember] = useState(true);
  const [saved, setSaved] = useState(false);
  const filled = useRef(false);
  // prefill once the form is on the page: this browser's remembered details first, else the account's saved details
  const formRef = useCallback((form: HTMLFormElement | null) => {
    if (!form || filled.current) return;
    filled.current = true;
    const me = readMe() ?? props.profile ?? null;
    if (!me) return;
    for (const f of ME_FIELDS) {
      const el = form.elements.namedItem(f) as HTMLInputElement | HTMLTextAreaElement | null;
      if (el && me[f] && f !== 'governorate') el.value = me[f]!;
    }
    if (me.governorate) setGov(me.governorate);
  }, [props.profile]);
  function forget(e: MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    writeMe(null);
    const form = (e.currentTarget as HTMLElement).closest('form');
    for (const f of ME_FIELDS) { const el = form?.elements.namedItem(f) as HTMLInputElement | null; if (el && f !== 'governorate') el.value = ''; }
    setGov('');
    setStatus(tx(locale, 'اتمسحت بياناتك من الجهاز ده.', 'Your details were cleared from this device.'));
  }
  const [cart, setCart] = useCart();
  const id = useId();
  const [gov, setGov] = useState('');
  // R9 F1: 'waiting' = the order is valid but the server's minimum fill time has not passed yet; it sends by itself
  const [state, setState] = useState<'idle' | 'waiting' | 'sending' | 'error'>('idle');
  const [errors, setErrors] = useState<Partial<Record<CheckoutField, string>>>({});
  const mountedAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const formEl = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    mountedAt.current = performance.now();
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);
  const [status, setStatus] = useState('');
  const [done, setDone] = useState<Receipt | null>(null);
  const key = useMemo(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replaceAll('-', '') : String(Date.now()) + Math.random().toString(36).slice(2, 12)), []);
  const methods = (Object.keys(props.methods) as Array<keyof Methods>).filter((m) => props.methods[m]);
  const subtotal = subtotalOf(cart, prices);
  const delivery = props.freeDelivery || !gov ? 0 : props.fees[gov] ?? 0;

  if (done) {
    return (
      <div className="booking-thanks" data-testid="order-thanks">
        <h2>{tx(locale, 'شكرًا! طلبك وصل.', 'Thank you! Your order is in.')}</h2>
        <p className="booking-ref">{tx(locale, 'رقم الطلب: ', 'Order code: ')}<bdi dir="ltr" data-testid="order-code">{done.code}</bdi></p>
        <ul className="store-lines">{done.items.map((i) => <li key={i.model} className="store-line"><span dir="ltr">{i.model.toUpperCase()} × {i.qty}</span><span>{egp(i.lineEgp, locale)}</span></li>)}</ul>
        <p className="store-total">{tx(locale, 'الإجمالي: ', 'Total: ')}<strong data-testid="order-total">{egp(done.totalEgp, locale)}</strong></p>
        <p>{tx(locale, 'هنكلمك على الموبايل نأكد الطلب.', 'We will call your mobile to confirm the order.')}</p>
        {done.trackUrl ? <p><a className="btn" href={done.trackUrl} data-testid="order-track">{tx(locale, 'تابع طلبك', 'Track your order')}</a></p> : null}
        {done.payment !== 'cod' ? (
          <p data-testid="order-pay">
            {tx(locale, 'ادفع بعد ما نأكد معاك: ', 'Pay after we confirm with you: ')}
            {METHOD_WORDS[done.payment][locale === 'ar' ? 0 : 1]} <bdi dir="ltr">{done.vodafoneNumber || done.instapayHandle || tx(locale, 'هنبعتلك البيانات', 'we will send you the details')}</bdi>
          </p>
        ) : null}
        {props.accounts && props.signedIn ? <p data-testid="order-in-account">{tx(locale, 'الطلب اتحفظ في حسابك.', 'The order is saved to your account.')} <a href={`/${locale}/account`}>{tx(locale, 'حسابي', 'My account')}</a></p> : null}
        {props.accounts && !props.signedIn && done.claim ? (
          <div className="account-card" data-testid="account-card">
            {saved ? (
              <p data-testid="account-card-done">{tx(locale, 'اتحفظ طلبك في حسابك.', 'Your order is saved to your account.')} <a href={`/${locale}/account`}>{tx(locale, 'حسابي', 'My account')}</a></p>
            ) : (
              <>
                <h3>{tx(locale, 'احفظ طلبك واعمل حساب في ثانية', 'Save your order with an account in a second')}</h3>
                <p>{tx(locale, 'اختياري: تتابع طلباتك وبياناتك تتملى لوحدها المرة الجاية.', 'Optional: follow your orders and get your details filled in next time.')}</p>
                <CustomerLogin locale={locale} google={!!props.google} claim={done.claim} next="stay" onDone={() => setSaved(true)} />
              </>
            )}
          </div>
        ) : null}
      </div>
    );
  }
  if (!count(cart)) return <p data-testid="cart-empty">{tx(locale, 'السلة فاضية.', 'Your cart is empty.')} <a href={`/${locale}/products`}>{tx(locale, 'شوف الكنترولرات', 'See the controllers')}</a></p>;

  /** R9 F2: mark the fields, then scroll to and focus the first one (after React has rendered the messages). */
  function showErrors(form: HTMLFormElement | null, found: Partial<Record<CheckoutField, string>>) {
    setErrors(found);
    setStatus(tx(locale, 'راجع الخانات اللي عليها علامة.', 'Check the marked fields.'));
    const first = firstInvalid(found);
    if (!form || !first) return;
    requestAnimationFrame(() => {
      const el = form.querySelector<HTMLElement>(`[name="${first}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.focus({ preventScroll: true });
    });
  }

  async function send(payload: Record<string, unknown>, f: FormData, retried = false) {
    timer.current = null;
    setState('sending');
    setStatus(tx(locale, 'بنبعت الطلب…', 'Sending your order…'));
    const res = await fetch('/api/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (res && (res.status === 201 || res.status === 200) && j?.code) {
      writeMe(remember ? Object.fromEntries(ME_FIELDS.map((k) => [k, String(f.get(k) ?? '').trim()])) : null);
      setDone(j);
      setCart({});
      return;
    }
    if (res?.status === 202 && !retried) {
      // the server's quiet answer to a form sent too fast: nothing was stored, so wait the full guard once more and
      // send again with the same idempotency key (it can never make a second order)
      setState('waiting');
      setStatus('');
      timer.current = setTimeout(() => void send(payload, f, true), ORDER_MIN_WAIT_MS);
      return;
    }
    setState('error');
    if (res?.status === 422 && j?.fieldErrors) {
      const found = visibleErrors(j.fieldErrors);
      if (firstInvalid(found)) showErrors(formEl.current, found);
      else setStatus(tx(locale, 'راجع السلة وجرّب تاني.', 'Check your cart and try again.'));
    } else if (res?.status === 422) setStatus(tx(locale, 'الصفحة فاتت عليها مدة طويلة. حدّث الصفحة وابعت تاني.', 'This page has been open too long. Reload it and send again.'));
    else if (res?.status === 409) setStatus(tx(locale, 'فيه كنترولر بقى مش متاح؛ راجع السلة.', 'A controller is no longer available; check your cart.'));
    else if (res?.status === 429) setStatus(tx(locale, 'طلبات كتير من نفس الرقم؛ كلّمنا على واتساب.', 'Too many orders from this number; message us on WhatsApp.'));
    else setStatus(tx(locale, 'حصلت مشكلة؛ جرّب تاني بعد شوية.', 'Something went wrong; please try again shortly.'));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === 'waiting' || state === 'sending') return;
    const form = e.currentTarget;
    const f = new FormData(form);
    const lines = MODELS.filter((m) => cart[m]).map((m) => ({ model: m, qty: cart[m] }));
    const payload = { ...Object.fromEntries(f.entries()), consent: f.get('consent') === 'on', lines, locale, t: props.token, idempotencyKey: key };
    // R9 F2: the server's own rules in the browser first, so every problem shows at once next to its field
    const check = validateOrder(payload, { methods: props.methods });
    if (!check.ok) {
      const found = visibleErrors(check.errors);
      if (firstInvalid(found)) return showErrors(form, found);
      if (check.errors.lines) { setStatus(tx(locale, 'راجع السلة وجرّب تاني.', 'Check your cart and try again.')); return; }
    }
    setErrors({});
    // R9 F1: never send before the server's minimum fill time (counted from mount, which is after the token was signed)
    const wait = orderWaitMs(mountedAt.current ?? performance.now(), performance.now());
    if (wait > 0) {
      setState('waiting');
      setStatus('');
      timer.current = setTimeout(() => void send(payload, f), wait);
      return;
    }
    await send(payload, f);
  }
  const errId = (name: CheckoutField) => `${id}-${name}-err`;
  const described = (name: CheckoutField) => (errors[name] ? errId(name) : undefined);
  const clear = (name: CheckoutField) => setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));
  const err = (name: CheckoutField) => {
    const code = errors[name];
    return code ? <p className="booking-error" id={errId(name)} data-testid={`field-error-${name}`}><Bidi text={fieldMessage(name, code, locale)} locale={locale} /></p> : null;
  };
  const field = (name: CheckoutField, ar: string, en: string, extra: Record<string, unknown> = {}, area = false) => {
    const common = { id: `${id}-${name}`, name, 'aria-invalid': !!errors[name], 'aria-describedby': described(name), onChange: () => clear(name), ...extra };
    return (
      <div className="booking-field">
        <label htmlFor={`${id}-${name}`}>{tx(locale, ar, en)}</label>
        {area ? <textarea rows={2} {...common} /> : <input {...common} />}
        {err(name)}
      </div>
    );
  };
  // R9 F3: only the parts that are true for this store's settings (cash on delivery on, delivery free)
  const reassurance = [
    tx(locale, 'هنكلمك نأكد الطلب والعنوان قبل الشحن', 'We’ll call to confirm the order and address before shipping'),
    props.methods.cod ? tx(locale, 'الدفع عند الاستلام', 'Cash on delivery') : null,
    props.freeDelivery ? tx(locale, 'التوصيل مجاني', 'Free delivery') : null,
  ].filter(Boolean).join(' · ');
  return (
    <form className="booking-form" onSubmit={submit} noValidate data-testid="checkout-form" ref={(el) => { formEl.current = el; formRef(el); }}>
      {props.accounts ? (
        <p className="checkout-account" data-testid="checkout-account">
          {props.signedIn
            ? <>{tx(locale, 'داخل بـ ', 'Signed in as ')}<bdi dir="ltr">{props.signedIn.email}</bdi></>
            : <>{tx(locale, 'عندك حساب؟ ', 'Have an account? ')}<a href={`/${locale}/account?next=checkout`} data-testid="checkout-login">{tx(locale, 'ادخل', 'Sign in')}</a></>}
        </p>
      ) : null}
      <Lines locale={locale} cart={cart} prices={prices} />
      {field('name', 'الاسم', 'Name', { autoComplete: 'name', required: true, maxLength: 60 })}
      {field('phone', 'الموبايل', 'Mobile', { autoComplete: 'tel', inputMode: 'tel', dir: 'ltr', required: true, maxLength: 20 })}
      {field('email', 'الإيميل (اختياري)', 'E-mail (optional)', { type: 'email', autoComplete: 'email', dir: 'ltr', maxLength: 120 })}
      <div className="booking-field">
        <label htmlFor={`${id}-governorate`}>{tx(locale, 'المحافظة', 'Governorate')}</label>
        <select id={`${id}-governorate`} name="governorate" required value={gov} onChange={(e) => { setGov(e.target.value); clear('governorate'); }} aria-invalid={!!errors.governorate} aria-describedby={described('governorate')}>
          <option value="">{tx(locale, 'اختار', 'Choose')}</option>
          {props.governorates.map((g) => <option key={g.value} value={g.value}>{locale === 'ar' ? g.ar : g.en}</option>)}
        </select>
        {err('governorate')}
      </div>
      {field('area', 'المنطقة', 'Area', { required: true, maxLength: 80 })}
      {field('address', 'العنوان', 'Address', { required: true, maxLength: 300 }, true)}
      {field('note', 'ملاحظة (اختياري)', 'Note (optional)', { maxLength: 500 }, true)}
      <fieldset className="booking-field" data-testid="pay-methods" aria-describedby={described('payment')}>
        <legend>{tx(locale, 'طريقة الدفع', 'Payment method')}</legend>
        <div className="v2-chip-row">
          {methods.map((m, i) => <label className="booking-chip" key={m}><input type="radio" name="payment" value={m} defaultChecked={i === 0} /> {METHOD_WORDS[m][locale === 'ar' ? 0 : 1]}</label>)}
        </div>
        {err('payment')}
      </fieldset>
      <div className="booking-hp" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      <div className="booking-consent">
        <div className="booking-check">
          <input type="checkbox" id={`${id}-consent`} name="consent" required data-testid="order-consent" aria-invalid={!!errors.consent} aria-describedby={described('consent')} onChange={() => clear('consent')} />
          <label htmlFor={`${id}-consent`}>{tx(locale, 'موافق على ', 'I agree to the ')}<a href={props.privacyHref} target="_blank" rel="noopener">{tx(locale, 'سياسة الخصوصية', 'privacy notice')}</a>{tx(locale, ' و', ' and the ')}<a href={props.returnsHref} target="_blank" rel="noopener">{tx(locale, 'شروط الاسترجاع والضمان', 'returns & warranty terms')}</a></label>
        </div>
        {err('consent')}
      </div>
      <div className="booking-check checkout-remember">
        <input type="checkbox" id={`${id}-remember`} checked={remember} onChange={(e) => setRemember(e.target.checked)} data-testid="remember-me" />
        <label htmlFor={`${id}-remember`}>{tx(locale, 'افتكر بياناتي على الجهاز ده', 'Remember my details on this device')}</label>
        <a href="#" onClick={forget} data-testid="forget-me">{tx(locale, 'امسح بياناتي', 'Clear my details')}</a>
      </div>
      <dl className="store-summary" data-testid="checkout-summary">
        <dt>{tx(locale, 'المنتجات', 'Subtotal')}</dt><dd>{egp(subtotal, locale)}</dd>
        <dt>{tx(locale, 'التوصيل', 'Delivery')}</dt><dd data-testid="checkout-delivery">{props.freeDelivery ? tx(locale, 'مجاني', 'Free') : egp(delivery, locale)}</dd>
        <dt>{tx(locale, 'الإجمالي', 'Total')}</dt><dd><strong data-testid="checkout-total">{egp(subtotal + delivery, locale)}</strong></dd>
      </dl>
      <p className="checkout-edit-cart"><a href={`/${locale}/cart`} data-testid="edit-cart">{tx(locale, 'عدّل السلة', 'Edit cart')}</a></p>
      <p className="checkout-reassure" data-testid="checkout-reassurance">{reassurance}</p>
      <p className="booking-status" role="status" aria-live="polite">{status}</p>
      <button type="submit" className="btn booking-submit" disabled={state === 'sending'} aria-disabled={state === 'waiting' || undefined} aria-busy={state === 'waiting' || state === 'sending'} data-state={state} data-testid="order-submit">
        {state === 'waiting' ? tx(locale, 'لحظة…', 'One moment…') : tx(locale, 'اطلب', 'Place order')}
      </button>
    </form>
  );
}
