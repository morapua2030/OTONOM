'use client';
/**
 * R5 simple store, client side: the cart lives in this browser (localStorage) and only holds model + quantity. Every
 * price, fee and total shown here comes from the server page props; the order API recomputes them anyway.
 */
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import type { Locale } from '@/lib/i18n.ts';

type Model = '4r' | '6r' | '16r';
type Cart = Partial<Record<Model, number>>;
const KEY = 'otonom-cart-v1';
const EVENT = 'otonom-cart';
const MODELS: Model[] = ['16r', '4r', '6r'];
const MAX_QTY = 20;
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

export type StorePrices = Record<Model, { priceEgp: number | null; available: boolean }>;

/** «أضف للسلة» on a product; an unavailable board shows «مش متاح دلوقتي» and no button. */
export function AddToCart({ locale, model, available }: { locale: Locale; model: Model; available: boolean }) {
  const [cart, setCart] = useCart();
  const [added, setAdded] = useState(false);
  if (!available) return <span className="v2-pill" data-testid={`unavailable-${model}`}>{tx(locale, 'مش متاح دلوقتي', 'Not available now')}</span>;
  return (
    <>
      <button type="button" className="btn" data-testid={`add-${model}`} onClick={() => { setCart({ ...cart, [model]: Math.min((cart[model] ?? 0) + 1, MAX_QTY) }); setAdded(true); }}>
        {tx(locale, 'أضف للسلة', 'Add to cart')}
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
    <a className="btn btn-sm secondary header-cart" href={`/${locale}/cart`} data-testid="header-cart" aria-label={tx(locale, `السلة، ${n} قطعة`, `Cart, ${n} items`)}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg> <bdi dir="ltr">{n}</bdi>
    </a>
  );
}

function Lines({ locale, cart, prices, setCart }: { locale: Locale; cart: Cart; prices: StorePrices; setCart?: (c: Cart) => void }) {
  const rows = MODELS.filter((m) => cart[m]);
  return (
    <ul className="store-lines" data-testid="cart-lines">
      {rows.map((m) => {
        const p = prices[m];
        const ok = p.available && typeof p.priceEgp === 'number';
        return (
          <li key={m} className="store-line" data-testid={`line-${m}`}>
            <span className="store-line-name" dir="ltr">{m.toUpperCase()}</span>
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
  if (!count(cart)) return <p data-testid="cart-empty">{tx(locale, 'السلة فاضية.', 'Your cart is empty.')} <a href={`/${locale}/products`}>{tx(locale, 'شوف الكنترولرز', 'See the controllers')}</a></p>;
  const blocked = MODELS.some((m) => cart[m] && !prices[m].available);
  return (
    <div className="store-cart">
      <Lines locale={locale} cart={cart} prices={prices} setCart={setCart} />
      <p className="store-total">{tx(locale, 'المنتجات: ', 'Subtotal: ')}<strong data-testid="cart-subtotal">{egp(subtotalOf(cart, prices), locale)}</strong></p>
      {blocked ? <p role="alert">{tx(locale, 'شيل الكنترولر اللي مش متاح علشان تكمّل.', 'Remove the unavailable controller to continue.')}</p> : <a className="btn" href={`/${locale}/checkout`} data-testid="to-checkout">{tx(locale, 'كمّل الطلب', 'Checkout')}</a>}
    </div>
  );
}

type Governorate = { value: string; ar: string; en: string };
type Methods = Record<'cod' | 'vodafone_cash' | 'instapay', boolean>;
type Receipt = { code: string; items: Array<{ model: Model; qty: number; lineEgp: number }>; subtotalEgp: number; deliveryEgp: number; totalEgp: number; payment: keyof Methods; vodafoneNumber?: string | null; instapayHandle?: string | null };
const METHOD_WORDS: Record<keyof Methods, [string, string]> = { cod: ['الدفع عند الاستلام', 'Cash on delivery'], vodafone_cash: ['فودافون كاش', 'Vodafone Cash'], instapay: ['إنستاباي', 'InstaPay'] };
const ERROR_WORDS: Record<string, [string, string]> = {
  REQUIRED: ['مطلوب', 'Required'], TOO_SHORT: ['قصير قوي', 'Too short'], TOO_LONG: ['طويل قوي', 'Too long'], INVALID: ['مش صحيح', 'Not valid'],
  EGYPTIAN_MOBILE: ['اكتب موبايل مصري صحيح', 'Enter a valid Egyptian mobile'], UNAVAILABLE: ['مش متاح', 'Not available'],
};

/** Checkout: the form, the server-priced summary, then the thank-you with the order code. */
export function CheckoutForm(props: {
  locale: Locale; prices: StorePrices; governorates: readonly Governorate[]; fees: Record<string, number>; freeDelivery: boolean; methods: Methods;
  token: string; privacyHref: string; returnsHref: string;
}) {
  const { locale, prices } = props;
  const [cart, setCart] = useCart();
  const id = useId();
  const [gov, setGov] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');
  const [errors, setErrors] = useState<Record<string, string>>({});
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
        {done.payment !== 'cod' ? (
          <p data-testid="order-pay">
            {tx(locale, 'ادفع بعد ما نأكد معاك: ', 'Pay after we confirm with you: ')}
            {METHOD_WORDS[done.payment][locale === 'ar' ? 0 : 1]} <bdi dir="ltr">{done.vodafoneNumber || done.instapayHandle || tx(locale, 'هنبعتلك البيانات', 'we will send you the details')}</bdi>
          </p>
        ) : null}
      </div>
    );
  }
  if (!count(cart)) return <p data-testid="cart-empty">{tx(locale, 'السلة فاضية.', 'Your cart is empty.')} <a href={`/${locale}/products`}>{tx(locale, 'شوف الكنترولرز', 'See the controllers')}</a></p>;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('sending');
    setErrors({});
    setStatus(tx(locale, 'بنبعت الطلب…', 'Sending your order…'));
    const lines = MODELS.filter((m) => cart[m]).map((m) => ({ model: m, qty: cart[m] }));
    const payload = { ...Object.fromEntries(f.entries()), consent: f.get('consent') === 'on', lines, locale, t: props.token, idempotencyKey: key };
    const res = await fetch('/api/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (res && (res.status === 201 || res.status === 200) && j?.code) { setDone(j); setCart({}); return; }
    setState('error');
    if (res?.status === 422 && j?.fieldErrors) { setErrors(j.fieldErrors); setStatus(tx(locale, 'راجع الخانات اللي عليها علامة.', 'Check the marked fields.')); }
    else if (res?.status === 409) setStatus(tx(locale, 'فيه كنترولر بقى مش متاح؛ راجع السلة.', 'A controller is no longer available; check your cart.'));
    else if (res?.status === 429) setStatus(tx(locale, 'طلبات كتير من نفس الرقم؛ كلّمنا على واتساب.', 'Too many orders from this number; message us on WhatsApp.'));
    else setStatus(tx(locale, 'حصلت مشكلة؛ جرّب تاني بعد شوية.', 'Something went wrong; please try again shortly.'));
  }
  const err = (name: string) => (errors[name] ? <p className="booking-hint" role="alert" data-testid={`err-${name}`}>{(ERROR_WORDS[errors[name]] ?? ERROR_WORDS.INVALID)[locale === 'ar' ? 0 : 1]}</p> : null);
  const field = (name: string, ar: string, en: string, extra: Record<string, unknown> = {}, area = false) => (
    <div className="booking-field">
      <label htmlFor={`${id}-${name}`}>{tx(locale, ar, en)}</label>
      {area ? <textarea id={`${id}-${name}`} name={name} rows={2} aria-invalid={!!errors[name]} {...extra} /> : <input id={`${id}-${name}`} name={name} aria-invalid={!!errors[name]} {...extra} />}
      {err(name)}
    </div>
  );
  return (
    <form className="booking-form" onSubmit={submit} noValidate data-testid="checkout-form">
      <Lines locale={locale} cart={cart} prices={prices} />
      {field('name', 'الاسم', 'Name', { autoComplete: 'name', required: true, maxLength: 60 })}
      {field('phone', 'الموبايل', 'Mobile', { autoComplete: 'tel', inputMode: 'tel', dir: 'ltr', required: true, maxLength: 20 })}
      {field('email', 'الإيميل (اختياري)', 'E-mail (optional)', { type: 'email', autoComplete: 'email', dir: 'ltr', maxLength: 120 })}
      <div className="booking-field">
        <label htmlFor={`${id}-governorate`}>{tx(locale, 'المحافظة', 'Governorate')}</label>
        <select id={`${id}-governorate`} name="governorate" required value={gov} onChange={(e) => setGov(e.target.value)} aria-invalid={!!errors.governorate}>
          <option value="">{tx(locale, 'اختار', 'Choose')}</option>
          {props.governorates.map((g) => <option key={g.value} value={g.value}>{locale === 'ar' ? g.ar : g.en}</option>)}
        </select>
        {err('governorate')}
      </div>
      {field('area', 'المنطقة', 'Area', { required: true, maxLength: 80 })}
      {field('address', 'العنوان', 'Address', { required: true, maxLength: 300 }, true)}
      {field('note', 'ملاحظة (اختياري)', 'Note (optional)', { maxLength: 500 }, true)}
      <fieldset className="booking-field" data-testid="pay-methods">
        <legend>{tx(locale, 'طريقة الدفع', 'Payment method')}</legend>
        <div className="v2-chip-row">
          {methods.map((m, i) => <label className="booking-chip" key={m}><input type="radio" name="payment" value={m} defaultChecked={i === 0} /> {METHOD_WORDS[m][locale === 'ar' ? 0 : 1]}</label>)}
        </div>
        {err('payment')}
      </fieldset>
      <div className="booking-hp" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      <div className="booking-consent">
        <div className="booking-check">
          <input type="checkbox" id={`${id}-consent`} name="consent" required data-testid="order-consent" />
          <label htmlFor={`${id}-consent`}>{tx(locale, 'موافق على ', 'I agree to the ')}<a href={props.privacyHref} target="_blank" rel="noopener">{tx(locale, 'سياسة الخصوصية', 'privacy notice')}</a>{tx(locale, ' و', ' and the ')}<a href={props.returnsHref} target="_blank" rel="noopener">{tx(locale, 'شروط الاسترجاع والضمان', 'returns & warranty terms')}</a></label>
        </div>
        {err('consent')}
      </div>
      <dl className="store-summary" data-testid="checkout-summary">
        <dt>{tx(locale, 'المنتجات', 'Subtotal')}</dt><dd>{egp(subtotal, locale)}</dd>
        <dt>{tx(locale, 'التوصيل', 'Delivery')}</dt><dd data-testid="checkout-delivery">{props.freeDelivery ? tx(locale, 'مجاني', 'Free') : egp(delivery, locale)}</dd>
        <dt>{tx(locale, 'الإجمالي', 'Total')}</dt><dd><strong data-testid="checkout-total">{egp(subtotal + delivery, locale)}</strong></dd>
      </dl>
      <p className="booking-status" role="status" aria-live="polite">{status}</p>
      <button type="submit" className="btn booking-submit" disabled={state === 'sending'} aria-busy={state === 'sending'} data-testid="order-submit">{tx(locale, 'اطلب', 'Place order')}</button>
    </form>
  );
}
