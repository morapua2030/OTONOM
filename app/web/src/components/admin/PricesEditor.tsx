'use client';
import { useRouter } from 'next/navigation';
import { Link } from '@payloadcms/ui';
import { useState, type FormEvent } from 'react';
import { PRICE_ISSUE_COPY, PRICES_V, type AdminLang, type Pair } from '@/admin-ui/copy.ts';
import { count } from '@/admin-ui/format.ts';
import {
  discountPercent, fieldListPart, isControllerKey, itemTotal, packageTotal, parseMoney, PRICE_FIELDS, PRICE_ITEMS, PRICE_KEYS, PRICE_LISTS, PRICE_PARTS,
  type ItemPrices, type PackageLine, type PriceKey, type PriceList, type PriceTable,
} from '@/lib/pricing.ts';
import s from './staff.module.css';
import p from './prices.module.css';

export type PricesPackage = { id: string; name: Pair; items: Array<PackageLine & { name: Pair }> };
type Field = keyof ItemPrices;
type Draft = Record<PriceKey, Record<Field, string>>;
type Big = { key: PriceKey; field: Field; from: number; to: number };
type Note = { kind: 'ok' | 'err'; lines: string[] };

const toDraft = (t: PriceTable): Draft =>
  Object.fromEntries(PRICE_KEYS.map((k) => [k, Object.fromEntries(PRICE_FIELDS.map((f) => [f, String(t[k][f])]))])) as Draft;

/** The table as typed: controllers' installation is always 0; anything that is not a number stays NaN (refused on Save). */
const fromDraft = (d: Draft): PriceTable =>
  Object.fromEntries(PRICE_KEYS.map((k) => [k, Object.fromEntries(PRICE_FIELDS.map((f) => [f, isControllerKey(k) && (f === 'install' || f === 'installB2b') ? 0 : parseMoney(d[k][f])]))])) as PriceTable;

const whole = (n: number) => Number.isFinite(n);

/**
 * R10 (B1/B2/B3) the price table, edited in place, with the computed discount and package totals updating as you type.
 * The server is the only authority: the Save sends the 32 numbers to POST /api/prices, which checks them, asks for a
 * second confirmation on a change over 50%, logs every change and updates the site. People who cannot edit see the
 * same numbers as text.
 */
export function PricesEditor(props: { lang: AdminLang; editable: boolean; canEditPackages: boolean; table: PriceTable; basis: string | null; packages: PricesPackage[] }) {
  const { lang, editable } = props;
  const t = (k: keyof typeof PRICES_V) => PRICES_V[k][lang];
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => toDraft(props.table));
  // after a Save the page re-renders with the stored list: show it (the message stays)
  const [seen, setSeen] = useState(props.basis);
  // the list version this page edits: the loaded one, then the one our own Save returned (a second Save is not "stale")
  const [basis, setBasis] = useState(props.basis);
  if (seen !== props.basis) {
    setSeen(props.basis);
    setBasis(props.basis);
    setDraft(toDraft(props.table));
  }
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [confirm, setConfirm] = useState<Big[] | null>(null);
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const current = fromDraft(draft);

  const itemName = (k: PriceKey) => PRICE_ITEMS.find((i) => i.key === k)?.label[lang] ?? k;
  const listName = (l: PriceList) => PRICE_LISTS.find((x) => x.value === l)?.label[lang] ?? l;
  const fieldName = (f: Field) => {
    const { list, part } = fieldListPart(f);
    return `${listName(list)} — ${PRICE_PARTS.find((x) => x.value === part)?.label[lang] ?? part}`;
  };
  const columnName = (f: Field) => `${t(fieldListPart(f).list === 'b2c' ? 'customers' : 'contractors')} — ${t(fieldListPart(f).part === 'unit' ? 'price' : 'install')}`;
  const pct = (b2c: number, b2b: number) => (whole(b2c) && whole(b2b) ? `${discountPercent(b2c, b2b)}%` : '—');
  const money = (n: number | null) =>
    n === null || !whole(n) ? '—' : lang === 'ar' ? <><bdi dir="ltr">{count(n)}</bdi> {t('egp')}</> : <>{t('egp')} <bdi dir="ltr">{count(n)}</bdi></>;
  const total = (items: readonly PackageLine[], list: PriceList) => {
    try {
      const n = packageTotal(items, current, list);
      return whole(n) ? n : null;
    } catch {
      return null;
    }
  };

  function edit(k: PriceKey, f: Field, value: string) {
    setDraft((d) => ({ ...d, [k]: { ...d[k], [f]: value } }));
    // a confirmation covers the numbers it showed: an edit after it asks again on the next Save
    if (confirm) setConfirm(null);
    if (bad.has(`${k}.${f}`)) setBad((b) => new Set([...b].filter((x) => x !== `${k}.${f}`)));
  }

  async function save(confirmed: boolean) {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch('/api/prices', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-correlation-id': crypto.randomUUID() },
        // NaN (not a number) travels as null and is refused by the server as "not a whole number"
        body: JSON.stringify({ prices: current, basis, confirm: confirmed }),
      });
      const j = (await r.json().catch(() => ({}))) as { code?: string; updatedAt?: string | null; changes?: Big[]; issues?: Array<{ code: keyof typeof PRICE_ISSUE_COPY; key: PriceKey; field?: Field }> };
      if (r.ok) {
        if (typeof j.updatedAt === 'string') setBasis(j.updatedAt);
        setConfirm(null);
        setBad(new Set());
        setNote({ kind: 'ok', lines: [t(j.code === 'NO_CHANGE' ? 'noChange' : 'saved')] });
        router.refresh();
        return;
      }
      if (j.code === 'CONFIRM_BIG_CHANGE') {
        setConfirm(j.changes ?? []);
        return;
      }
      setConfirm(null);
      if (j.code === 'PRICE_INVALID' && j.issues?.length) {
        setBad(new Set(j.issues.map((i) => `${i.key}.${i.field ?? 'unit'}`)));
        setNote({ kind: 'err', lines: j.issues.map((i) => `${itemName(i.key)} · ${fieldName(i.field ?? 'unit')}: ${(PRICE_ISSUE_COPY[i.code] ?? PRICES_V.failed)[lang]}`) });
      } else {
        setNote({ kind: 'err', lines: [t(j.code === 'STALE' ? 'stale' : r.status === 401 ? 'signIn' : r.status === 403 ? 'forbidden' : 'failed')] });
      }
    } catch {
      setNote({ kind: 'err', lines: [t('failed')] });
    } finally {
      setBusy(false);
    }
  }

  function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (editable && !busy) void save(false);
  }

  function cell(k: PriceKey, f: Field) {
    const id = `price-${k}-${f}`;
    if (isControllerKey(k) && (f === 'install' || f === 'installB2b')) {
      return <span data-testid={id} className={p.dash}><span aria-hidden="true">—</span><span className={s.srOnly}>{t('noInstall')}</span></span>;
    }
    if (!editable) return <bdi dir="ltr" data-testid={id}>{count(props.table[k][f])}</bdi>;
    const invalid = bad.has(`${k}.${f}`);
    return (
      <input
        className={p.input}
        data-testid={id}
        name={`${k}.${f}`}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        value={draft[k][f]}
        onChange={(e) => edit(k, f, e.target.value)}
        aria-label={`${itemName(k)} — ${columnName(f)}`}
        aria-invalid={invalid || undefined}
      />
    );
  }

  return (
    <>
      <form onSubmit={submit} noValidate className={p.form}>
        {!editable ? <p className={s.banner} data-testid="prices-view-only">{t('viewOnly')}</p> : null}
        <div className={s.tableWrap}>
          <table className={`${s.table} ${p.prices}`} data-testid="prices-table">
            <caption className={s.srOnly}>{t('caption')}</caption>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>{t('item')}</th>
                <th scope="colgroup" colSpan={2} className={p.group}>{t('customers')}</th>
                <th scope="colgroup" colSpan={2} className={p.group}>{t('contractors')}</th>
                <th scope="col" rowSpan={2} className={s.num}>{t('discount')}</th>
              </tr>
              <tr>
                <th scope="col">{t('price')}</th>
                <th scope="col">{t('install')}</th>
                <th scope="col">{t('price')}</th>
                <th scope="col">{t('install')}</th>
              </tr>
            </thead>
            <tbody>
              {PRICE_ITEMS.map(({ key }) => (
                <tr key={key} data-testid={`price-row-${key}`}>
                  <th scope="row" className={p.rowHead}>{itemName(key)}</th>
                  {PRICE_FIELDS.map((f) => <td key={f} data-label={columnName(f)}>{cell(key, f)}</td>)}
                  <td className={s.num} data-label={t('discount')} data-testid={`price-${key}-discount`}>
                    <bdi dir="ltr">{pct(itemTotal(current[key], 'b2c'), itemTotal(current[key], 'b2b'))}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {confirm ? (
          <div className={`${s.banner} ${p.confirm}`} role="alert" data-testid="prices-confirm-box">
            <p className={p.confirmLine}>{t('confirmLine')}</p>
            <ul className={p.list}>
              {confirm.map((c) => (
                <li key={`${c.key}.${c.field}`}>{itemName(c.key)} · {fieldName(c.field)}: <bdi dir="ltr">{count(c.from)} → {count(c.to)}</bdi></li>
              ))}
            </ul>
            <div className={s.actions}>
              <button type="button" className={s.btn} onClick={() => void save(true)} disabled={busy} data-testid="prices-confirm">{busy ? t('saving') : t('confirmYes')}</button>
              <button type="button" className={`${s.btn} ${s.btnSecondary}`} onClick={() => setConfirm(null)} disabled={busy}>{t('confirmNo')}</button>
            </div>
          </div>
        ) : null}

        {editable ? (
          <div className={s.actions}>
            <button type="submit" className={s.btn} disabled={busy} aria-busy={busy} data-testid="prices-save">{busy ? t('saving') : t('save')}</button>
          </div>
        ) : null}
        {note ? (
          <div className={`${s.result} ${note.kind === 'ok' ? s.ok : s.err}`} role={note.kind === 'ok' ? 'status' : 'alert'} data-testid={note.kind === 'ok' ? 'prices-saved' : 'prices-error'}>
            {note.lines.length > 1 ? <ul className={p.list}>{note.lines.map((line, i) => <li key={i}>{line}</li>)}</ul> : note.lines[0]}
          </div>
        ) : null}
      </form>

      <section className={s.section} data-testid="prices-packages" aria-labelledby="prices-packages-title">
        <h2 id="prices-packages-title">{t('packages')}</h2>
        {props.packages.length ? (
          <div className={s.tableWrap}>
            <table className={`${s.table} ${p.prices}`}>
              <caption className={s.srOnly}>{t('packagesCaption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('package')}</th>
                  <th scope="col">{t('contents')}</th>
                  <th scope="col" className={s.num}>{t('totalB2c')}</th>
                  <th scope="col" className={s.num}>{t('totalB2b')}</th>
                  <th scope="col" className={s.num}>{t('discount')}</th>
                </tr>
              </thead>
              <tbody>
                {props.packages.map((pkg) => {
                  const b2c = total(pkg.items, 'b2c');
                  const b2b = total(pkg.items, 'b2b');
                  return (
                    <tr key={pkg.id} data-testid={`package-row-${pkg.id}`}>
                      <th scope="row" className={p.rowHead}>{pkg.name[lang]}</th>
                      <td data-label={t('contents')}>
                        <ul className={p.items}>
                          {pkg.items.map((it, i) => <li key={`${it.key}-${i}`}>{it.name[lang]} <bdi dir="ltr">× {it.quantity}</bdi></li>)}
                        </ul>
                      </td>
                      <td className={s.num} data-label={t('totalB2c')} data-testid={`package-total-${pkg.id}-b2c`}>{money(b2c)}</td>
                      <td className={s.num} data-label={t('totalB2b')} data-testid={`package-total-${pkg.id}-b2b`}>{money(b2b)}</td>
                      <td className={s.num} data-label={t('discount')} data-testid={`package-discount-${pkg.id}`}><bdi dir="ltr">{b2c === null || b2b === null ? '—' : pct(b2c, b2b)}</bdi></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={s.muted}>{t('noPackages')}</p>
        )}
        <p className={s.muted} data-testid="prices-packages-note">{t('packagesNote')}</p>
        {props.canEditPackages ? (
          <div className={s.actions}>
            <Link className={`${s.btn} ${s.btnSecondary}`} href="/admin/collections/catalog-packages" prefetch={false}>{t('editPackages')}</Link>
          </div>
        ) : null}
      </section>
    </>
  );
}
