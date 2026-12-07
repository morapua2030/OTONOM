'use client';
import { useEffect, useState } from 'react';
import { Link, useDocumentInfo, useTranslation } from '@payloadcms/ui';
import { ORDER_STATUSES } from '@/lib/store.ts';
import { CONTRACTOR_V as V, langOf, PAGE, pick } from '../copy.ts';
import { count, dateOnly } from '../format.ts';
import { Icon } from '../icons.tsx';
import { StatusBadge } from '../StatusBadge.tsx';

/** The page line under the contractor's name (M4 rule: every page says what it is for in one line). Display only. */
export function ContractorTop() {
  const { i18n } = useTranslation();
  return <p className="otn-line" data-testid="contractor-line">{pick(PAGE.contractor.line, langOf(i18n.language))}</p>;
}

type OrderRow = { id: number | string; code: string; status: string; totalEgp: number | null; createdAt: string };
type Loaded = { orders: OrderRow[]; yearTotalEgp: number; canCreate: boolean };
type State = { kind: 'loading' } | { kind: 'denied' } | { kind: 'error' } | ({ kind: 'ready' } & Loaded);

const egp = (n: number | null | undefined, lang: 'ar' | 'en') => `${count(Number(n) || 0)} ${pick(V.egp, lang)}`;

/**
 * R10 (C3): «الطلبيات» on one contractor: the confirmed total of this Cairo year, then every order of this contractor,
 * newest first (code → the order, status, total, date), and «طلبية جديدة» (the new-order screen, preselected).
 * Read through GET /api/contractor-orders/:id with the person's own session: roles that cannot read orders (leads.read)
 * get «مش متاح لدورك» instead of the list. Display only; nothing here changes an order.
 */
export function ContractorOrders() {
  const { i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const { id } = useDocumentInfo();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    if (id === undefined || id === null || id === '') return;
    let live = true;
    setState({ kind: 'loading' });
    fetch(`/api/contractor-orders/${encodeURIComponent(String(id))}`, { credentials: 'include', cache: 'no-store' })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 403) return setState({ kind: 'denied' });
        if (!r.ok) return setState({ kind: 'error' });
        const body = (await r.json()) as Loaded;
        if (live) setState({ kind: 'ready', orders: Array.isArray(body.orders) ? body.orders : [], yearTotalEgp: Number(body.yearTotalEgp) || 0, canCreate: body.canCreate === true });
      })
      .catch(() => live && setState({ kind: 'error' }));
    return () => {
      live = false;
    };
  }, [id]);

  const saved = id !== undefined && id !== null && id !== '';
  const kind = saved ? state.kind : 'new';
  return (
    <section className="otn-latest otn-contractor-orders" aria-labelledby="otn-contractor-orders-title" data-testid="contractor-orders" data-state={kind}>
      <div className="otn-section-head">
        <h2 className="otn-section-title" id="otn-contractor-orders-title">{pick(V.orders, lang)}</h2>
        {state.kind === 'ready' && saved && state.canCreate ? (
          <Link href={`/admin/new-order?contractor=${encodeURIComponent(String(id))}`} prefetch={false} className="otn-btn otn-btn--outline" data-testid="contractor-new-order">
            <Icon name="plus" />
            <span>{pick(V.newOrder, lang)}</span>
          </Link>
        ) : null}
      </div>
      {!saved ? <p className="otn-empty">{pick(V.saveFirst, lang)}</p> : null}
      {saved && state.kind === 'loading' ? <p className="otn-empty" role="status">{pick(V.loading, lang)}</p> : null}
      {saved && state.kind === 'denied' ? <p className="otn-empty" data-testid="contractor-orders-denied">{pick(V.notAllowed, lang)}</p> : null}
      {saved && state.kind === 'error' ? <p className="otn-empty" role="alert">{pick(V.loadError, lang)}</p> : null}
      {saved && state.kind === 'ready' ? (
        <>
          <div className="otn-card otn-card--attention" data-testid="contractor-year-total">
            <p className="otn-card__label">{pick(V.yearTotal, lang)}</p>
            <p className="otn-card__value">{egp(state.yearTotalEgp, lang)}</p>
            <p className="otn-card__note">{pick(V.yearTotalNote, lang)}</p>
          </div>
          {state.orders.length ? (
            <ul className="otn-latest__list" data-testid="contractor-orders-list">
              {state.orders.map((o) => {
                const s = ORDER_STATUSES.find((x) => x.value === o.status);
                return (
                  <li key={String(o.id)} className="otn-latest__row">
                    <Link href={`/admin/collections/orders/${encodeURIComponent(String(o.id))}`} prefetch={false} className="otn-latest__link">
                      <span className="otn-latest__main">
                        <bdi className="otn-latest__ref" dir="ltr" title={pick(V.code, lang)}>{o.code}</bdi>
                        <span className="otn-latest__name" title={pick(V.total, lang)}>{egp(o.totalEgp, lang)}</span>
                      </span>
                      <span className="otn-latest__meta" title={pick(V.date, lang)}>{dateOnly(o.createdAt, lang)}</span>
                      <StatusBadge status={o.status} label={s ? (lang === 'ar' ? s.ar : s.en) : o.status} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="otn-empty">{pick(V.noOrders, lang)}</p>
          )}
        </>
      ) : null}
    </section>
  );
}
