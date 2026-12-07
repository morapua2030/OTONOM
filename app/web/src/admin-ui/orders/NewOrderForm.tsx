'use client';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { NEW_ORDER, pick, type AdminLang } from '../copy.ts';

type Option = { value: string; label: string };
type Tier = 'b2c' | 'b2b';
type Model = '4r' | '6r' | '16r';
type PackageId = 'premium' | 'plus' | 'essential';
type Units = Record<Tier, { controllers: Record<Model, number | null>; packages: Record<PackageId, number | null> }>;
type ContractorRow = { id: number | string; companyName: string; contactName: string | null; mobile: string; type: string };
type Options = { units: Units; methods: string[]; delivery: { free: boolean; fees: Record<string, number> }; contractors: ContractorRow[]; owner: boolean };
type Line = { key: number; kind: 'controller' | 'package'; model: Model; packageId: PackageId; qty: string };

const MODELS: Model[] = ['4r', '6r', '16r'];
const PACKAGES: Array<{ value: PackageId; label: string }> = [
  { value: 'premium', label: 'Premium' },
  { value: 'plus', label: 'Plus' },
  { value: 'essential', label: 'Essential' },
];
const money = (n: number, lang: AdminLang) => (lang === 'ar' ? `${n.toLocaleString('en-US')} ج.م` : `EGP ${n.toLocaleString('en-US')}`);
const newKey = () => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return `staff-${Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 30)}`;
};

/**
 * R10 (D2): the team's new order. The unit prices shown come from the list that matches the type (customer → B2C,
 * contractor → B2B) and are read-only; they are only a preview: the server prices the order again when it is saved.
 */
export function NewOrderForm(props: { lang: AdminLang; initialContractor: string | null; governorates: Option[]; sources: Option[]; methods: Option[]; contractorTypes: Option[] }) {
  const { lang } = props;
  const t = (k: keyof typeof NEW_ORDER) => pick(NEW_ORDER[k] as { ar: string; en: string }, lang);
  const uid = useId();
  const [opts, setOpts] = useState<Options | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [type, setType] = useState<'customer' | 'contractor'>(props.initialContractor ? 'contractor' : 'customer');
  const [contractorId, setContractorId] = useState(props.initialContractor ?? '');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [nc, setNc] = useState({ companyName: '', contactName: '', mobile: '', type: 'contractor' });
  const [lines, setLines] = useState<Line[]>([{ key: 1, kind: 'controller', model: '16r', packageId: 'plus', qty: '1' }]);
  const [f, setF] = useState({ source: props.sources[1]?.value ?? props.sources[0]?.value ?? '', payment: '', name: '', phone: '', email: '', governorate: '', area: '', address: '', note: '', quoteValidDays: '', extraDiscountEgp: '', discountReason: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const idempotencyKey = useRef('');
  const autoFilled = useRef({ name: '', phone: '' });
  const nextLine = useRef(2);

  useEffect(() => {
    idempotencyKey.current = newKey();
    let live = true;
    fetch('/api/staff-orders/options', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Options) => {
        if (!live) return;
        setOpts(j);
        setF((x) => (x.payment || !j.methods.length ? x : { ...x, payment: j.methods[0]! }));
      })
      .catch(() => live && setLoadFailed(true));
    return () => { live = false; };
  }, []);

  const tier: Tier = type === 'contractor' ? 'b2b' : 'b2c';
  const picked = useMemo(() => opts?.contractors.find((c) => String(c.id) === contractorId) ?? null, [opts, contractorId]);
  // a contractor fills the customer's name and mobile (its contact or company, and its mobile) unless typed by hand
  useEffect(() => {
    if (type !== 'contractor') return;
    const name = adding ? nc.contactName || nc.companyName : picked ? picked.contactName || picked.companyName : '';
    const phone = adding ? nc.mobile : picked?.mobile ?? '';
    const before = autoFilled.current;
    autoFilled.current = { name, phone };
    setF((x) => ({
      ...x,
      name: !x.name || x.name === before.name ? name : x.name,
      phone: !x.phone || x.phone === before.phone ? phone : x.phone,
    }));
  }, [type, adding, picked, nc.companyName, nc.contactName, nc.mobile]);

  const unitOf = (l: Line): number | null => (opts ? (l.kind === 'controller' ? opts.units[tier].controllers[l.model] : opts.units[tier].packages[l.packageId]) : null);
  const qtyOf = (l: Line) => (/^\d+$/.test(l.qty) ? Number(l.qty) : 0);
  const subtotal = lines.reduce((s, l) => s + (unitOf(l) ?? 0) * qtyOf(l), 0);
  const delivery = opts && f.governorate && !opts.delivery.free ? opts.delivery.fees[f.governorate] ?? 0 : 0;
  const discount = /^\d+$/.test(f.extraDiscountEgp.trim()) ? Number(f.extraDiscountEgp.trim()) : 0;
  const counted = opts?.owner ? discount : 0;
  const total = subtotal - counted + delivery;
  const methods = props.methods.filter((m) => opts?.methods.includes(m.value));
  const q = query.trim().toLowerCase();
  const shown = (opts?.contractors ?? []).filter((c) => !q || String(c.id) === contractorId || [c.companyName, c.contactName ?? '', c.mobile].some((s) => s.toLowerCase().includes(q)));

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const err = (k: string) => (errors[k] ? pick((NEW_ORDER.errors as Record<string, { ar: string; en: string }>)[errors[k]!] ?? NEW_ORDER.errors.INVALID, lang) : '');
  const invalid = (k: string) => (errors[k] ? { 'aria-invalid': true as const, 'aria-describedby': `${uid}-${k}-err` } : {});

  function field(k: string, label: string, control: ReactNode, opt?: { optional?: boolean; wide?: boolean }) {
    return (
      <div className={`otn-no-field${opt?.wide ? ' otn-no-field--wide' : ''}`}>
        <label htmlFor={`${uid}-${k}`}>
          {label}
          {opt?.optional ? <span className="otn-no-optional"> ({t('optional')})</span> : null}
        </label>
        {control}
        {errors[k] ? <p className="otn-no-error" id={`${uid}-${k}-err`}>{err(k)}</p> : null}
      </div>
    );
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setStatus(t('saving'));
    const payload = {
      customerType: type,
      ...(type === 'contractor' ? (adding ? { newContractor: nc } : { contractor: contractorId }) : {}),
      lines: lines.map((l) => (l.kind === 'controller' ? { kind: 'controller', model: l.model, qty: qtyOf(l) } : { kind: 'package', packageId: l.packageId, qty: qtyOf(l) })),
      ...f,
      locale: 'ar',
      idempotencyKey: idempotencyKey.current,
    };
    const res = await fetch('/api/staff-orders', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { url?: string; fieldErrors?: Record<string, string>; code?: string } | null;
    if (res && (res.status === 201 || res.status === 200) && j?.url) {
      window.location.assign(j.url);
      return;
    }
    setBusy(false);
    if (j?.fieldErrors && Object.keys(j.fieldErrors).length) {
      setErrors(j.fieldErrors);
      setStatus(t('fixErrors'));
      return;
    }
    setStatus(t('failed'));
  }

  if (loadFailed) return <p className="otn-empty" role="alert" data-testid="new-order-load-error">{t('loadError')}</p>;
  if (!opts) return <p className="otn-empty" role="status">{t('loading')}</p>;

  return (
    <form className="otn-new-order" onSubmit={save} noValidate data-testid="new-order-form" data-tier={tier}>
      <fieldset className="otn-no-section">
        <legend className="otn-no-title">{t('who')}</legend>
        <div className="otn-no-types" role="radiogroup">
          {(['customer', 'contractor'] as const).map((v) => (
            <label key={v} className="otn-no-type">
              <input type="radio" name="customerType" value={v} checked={type === v} onChange={() => setType(v)} data-testid={`new-order-type-${v}`} />
              <span>{t(v)}</span>
            </label>
          ))}
        </div>
        <p className="otn-no-help">{t(type === 'contractor' ? 'b2bNote' : 'b2cNote')}</p>
        {type === 'contractor' ? (
          adding ? (
            <div className="otn-no-sub" data-testid="new-order-new-contractor">
              <p className="otn-no-label">{t('newContractor')}</p>
              <div className="otn-no-grid">
                {field('companyName', t('companyName'), <input id={`${uid}-companyName`} value={nc.companyName} maxLength={120} onChange={(e) => setNc({ ...nc, companyName: e.target.value })} data-testid="new-order-new-company" {...invalid('companyName')} />)}
                {field('contactName', t('contactName'), <input id={`${uid}-contactName`} value={nc.contactName} maxLength={80} onChange={(e) => setNc({ ...nc, contactName: e.target.value })} data-testid="new-order-new-contact" {...invalid('contactName')} />, { optional: true })}
                {field('contractorMobile', t('mobile'), <input id={`${uid}-contractorMobile`} dir="ltr" inputMode="tel" value={nc.mobile} maxLength={20} onChange={(e) => setNc({ ...nc, mobile: e.target.value })} data-testid="new-order-new-mobile" {...invalid('contractorMobile')} />)}
                {field('contractorType', t('contractorType'), (
                  <select id={`${uid}-contractorType`} value={nc.type} onChange={(e) => setNc({ ...nc, type: e.target.value })} data-testid="new-order-new-type" {...invalid('contractorType')}>
                    {props.contractorTypes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ))}
              </div>
              <button type="button" className="otn-btn-link" onClick={() => setAdding(false)} data-testid="new-order-pick-contractor">{t('pickExisting')}</button>
            </div>
          ) : (
            <div className="otn-no-sub">
              <div className="otn-no-grid">
                {field('contractorSearch', t('searchContractor'), <input id={`${uid}-contractorSearch`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="new-order-contractor-search" />)}
                {field('contractor', t('pickContractor'), (
                  <select id={`${uid}-contractor`} value={contractorId} onChange={(e) => setContractorId(e.target.value)} data-testid="new-order-contractor" {...invalid('contractor')}>
                    <option value="">{t('choose')}</option>
                    {shown.map((c) => <option key={String(c.id)} value={String(c.id)}>{c.companyName}{c.contactName ? ` — ${c.contactName}` : ''} ({c.mobile})</option>)}
                  </select>
                ))}
              </div>
              {q && !shown.length ? <p className="otn-no-help">{t('noContractors')}</p> : null}
              <button type="button" className="otn-btn-link" onClick={() => setAdding(true)} data-testid="new-order-add-contractor">{t('addContractor')}</button>
            </div>
          )
        ) : null}
      </fieldset>

      <fieldset className="otn-no-section">
        <legend className="otn-no-title">{t('lines')}</legend>
        <div className="otn-no-lines" data-testid="new-order-lines">
          {lines.map((l) => {
            const unit = unitOf(l);
            const lineId = `${uid}-line-${l.key}`;
            return (
              <div key={l.key} className="otn-no-line" data-testid="new-order-line">
                <div className="otn-no-field">
                  <label htmlFor={`${lineId}-kind`}>{t('lineKind')}</label>
                  <select id={`${lineId}-kind`} value={l.kind} onChange={(e) => setLine(l.key, { kind: e.target.value as Line['kind'] })} data-testid="new-order-line-kind">
                    <option value="controller">{t('controller')}</option>
                    <option value="package">{t('package')}</option>
                  </select>
                </div>
                {l.kind === 'controller' ? (
                  <div className="otn-no-field">
                    <label htmlFor={`${lineId}-model`}>{t('model')}</label>
                    <select id={`${lineId}-model`} dir="ltr" value={l.model} onChange={(e) => setLine(l.key, { model: e.target.value as Model })} data-testid="new-order-line-model">
                      {MODELS.map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)}
                    </select>
                  </div>
                ) : (
                  <div className="otn-no-field">
                    <label htmlFor={`${lineId}-package`}>{t('packageName')}</label>
                    <select id={`${lineId}-package`} dir="ltr" value={l.packageId} onChange={(e) => setLine(l.key, { packageId: e.target.value as PackageId })} data-testid="new-order-line-package">
                      {PACKAGES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </div>
                )}
                <div className="otn-no-field otn-no-field--qty">
                  <label htmlFor={`${lineId}-qty`}>{t('qty')}</label>
                  <input id={`${lineId}-qty`} dir="ltr" inputMode="numeric" value={l.qty} maxLength={3} onChange={(e) => setLine(l.key, { qty: e.target.value.replace(/[^\d]/g, '') })} data-testid="new-order-line-qty" />
                </div>
                <div className="otn-no-field">
                  <span className="otn-no-label">{t('unit')}</span>
                  <output className="otn-no-money" data-testid="new-order-unit" data-value={unit ?? ''}>{unit === null ? t('unpriced') : money(unit, lang)}</output>
                </div>
                <div className="otn-no-field">
                  <span className="otn-no-label">{t('lineTotal')}</span>
                  <output className="otn-no-money" data-testid="new-order-line-total">{unit === null ? '—' : money(unit * qtyOf(l), lang)}</output>
                </div>
                {lines.length > 1 ? (
                  <button type="button" className="otn-btn-link otn-no-remove" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} data-testid="new-order-remove-line">{t('removeLine')}</button>
                ) : <span />}
              </div>
            );
          })}
        </div>
        {errors.lines ? <p className="otn-no-error" role="alert">{err('lines')}</p> : null}
        <div className="otn-no-actions">
          <button type="button" className="otn-btn otn-btn--outline" disabled={lines.length >= 10} onClick={() => setLines((ls) => [...ls, { key: nextLine.current++, kind: 'controller', model: '16r', packageId: 'plus', qty: '1' }])} data-testid="new-order-add-line">{t('addLine')}</button>
        </div>
        <dl className="otn-no-sum">
          <dt>{t('subtotal')}</dt><dd data-testid="new-order-subtotal" data-value={subtotal}>{money(subtotal, lang)}</dd>
          {discount ? (<><dt>{t('discount')}</dt><dd data-testid="new-order-discount-shown">{opts.owner ? `−${money(discount, lang)}` : '—'}</dd></>) : null}
          <dt>{t('delivery')}</dt><dd data-testid="new-order-delivery">{money(delivery, lang)}</dd>
          <dt className="otn-no-total">{t('total')}</dt><dd className="otn-no-total" data-testid="new-order-total" data-value={total}>{money(total, lang)}</dd>
        </dl>
        <p className="otn-no-help">{t('priceNote')}</p>
      </fieldset>

      <fieldset className="otn-no-section">
        <legend className="otn-no-title">{t('details')}</legend>
        <div className="otn-no-grid">
          {field('source', t('source'), (
            <select id={`${uid}-source`} value={f.source} onChange={set('source')} data-testid="new-order-source" {...invalid('source')}>
              {props.sources.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
          {field('payment', t('payment'), (
            <select id={`${uid}-payment`} value={f.payment} onChange={set('payment')} data-testid="new-order-payment" {...invalid('payment')}>
              {methods.length ? methods.map((o) => <option key={o.value} value={o.value}>{o.label}</option>) : <option value="">{t('noMethods')}</option>}
            </select>
          ))}
          {field('quoteValidDays', t('quoteDays'), <input id={`${uid}-quoteValidDays`} dir="ltr" inputMode="numeric" value={f.quoteValidDays} maxLength={3} onChange={set('quoteValidDays')} data-testid="new-order-quote-days" {...invalid('quoteValidDays')} />, { optional: true })}
        </div>
        <div className="otn-no-grid">
          {field('extraDiscountEgp', t('extraDiscount'), <input id={`${uid}-extraDiscountEgp`} dir="ltr" inputMode="numeric" value={f.extraDiscountEgp} maxLength={9} onChange={set('extraDiscountEgp')} data-testid="new-order-discount" {...invalid('extraDiscountEgp')} />, { optional: true })}
          {field('discountReason', t('discountReason'), <input id={`${uid}-discountReason`} value={f.discountReason} maxLength={300} onChange={set('discountReason')} data-testid="new-order-discount-reason" {...invalid('discountReason')} />, { optional: true, wide: true })}
        </div>
        {discount ? <p className="otn-no-help" data-testid="new-order-discount-note">{t(opts.owner ? 'discountOwner' : 'discountOthers')}</p> : null}
      </fieldset>

      <fieldset className="otn-no-section">
        <legend className="otn-no-title">{t('customerDetails')}</legend>
        <div className="otn-no-grid">
          {field('name', t('name'), <input id={`${uid}-name`} value={f.name} maxLength={60} autoComplete="off" onChange={set('name')} data-testid="new-order-name" {...invalid('name')} />)}
          {field('phone', t('phone'), <input id={`${uid}-phone`} dir="ltr" inputMode="tel" value={f.phone} maxLength={20} autoComplete="off" onChange={set('phone')} data-testid="new-order-phone" {...invalid('phone')} />)}
          {field('email', t('email'), <input id={`${uid}-email`} dir="ltr" type="email" value={f.email} maxLength={120} autoComplete="off" onChange={set('email')} data-testid="new-order-email" {...invalid('email')} />, { optional: true })}
          {field('governorate', t('governorate'), (
            <select id={`${uid}-governorate`} value={f.governorate} onChange={set('governorate')} data-testid="new-order-governorate" {...invalid('governorate')}>
              <option value="">{t('choose')}</option>
              {props.governorates.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
          {field('area', t('area'), <input id={`${uid}-area`} value={f.area} maxLength={80} onChange={set('area')} data-testid="new-order-area" {...invalid('area')} />)}
        </div>
        {field('address', t('address'), <textarea id={`${uid}-address`} rows={2} value={f.address} maxLength={300} onChange={set('address')} data-testid="new-order-address" {...invalid('address')} />, { wide: true })}
        {field('note', t('note'), <textarea id={`${uid}-note`} rows={2} value={f.note} maxLength={500} onChange={set('note')} data-testid="new-order-note" {...invalid('note')} />, { optional: true, wide: true })}
      </fieldset>

      <div className="otn-no-actions">
        <button type="submit" className="btn btn--style-primary btn--size-medium" disabled={busy || !methods.length} aria-busy={busy} data-testid="new-order-save">{busy ? t('saving') : t('save')}</button>
        <p className="otn-no-status" role="status" aria-live="polite" data-testid="new-order-status">{status}</p>
      </div>
    </form>
  );
}
