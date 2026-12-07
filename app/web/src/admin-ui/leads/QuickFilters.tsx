import type { SanitizedPermissions, ServerProps, Where } from 'payload';
import { Link } from '@payloadcms/ui';
import { can } from '@otonom/domain';
import { LEAD_STATUSES } from '@/lib/leads.ts';
import { ORDER_STATUSES } from '@/lib/store.ts';
import { CUSTOMER_TYPES, ORDER_SOURCES } from '@/lib/order-vocab.ts';
import { langOf, LEAD_STATUS_COPY, ORDER_R10, pick, UI, type Pair } from '../copy.ts';
import { count as fmtCount } from '../format.ts';

type Props = ServerProps & { searchParams?: Record<string, string | string[] | undefined>; permissions?: SanitizedPermissions };

/** The status filter in the URL, in either form Payload uses (flat, or rewritten to or[0][and][0]). */
function currentStatus(searchParams: Props['searchParams']): string | null {
  for (const [k, v] of Object.entries(searchParams ?? {})) if (/status\]\[equals\]$/.test(k) && typeof v === 'string') return v;
  return null;
}

/**
 * Quick filters above the bookings table (R3, M6): All + each status, with counts. The links only set the URL filter
 * Payload's list already understands; the list itself still loads through Payload with the person's own access.
 * Counts are shown only when Payload's permissions for this request allow reading bookings (MFA included).
 */
export async function LeadQuickFilters(props: Props) {
  const role = (props.user as { role?: string } | undefined)?.role;
  const lang = langOf(props.i18n?.language);
  const readable = !!props.permissions?.collections?.leads?.read && can(role, 'leads.read');
  if (!readable || !props.payload) return null;
  const countWhere = async (where?: Where) => (await props.payload!.count({ collection: 'leads', where, overrideAccess: true })).totalDocs;
  const [all, ...per] = await Promise.all([countWhere(), ...LEAD_STATUSES.map((s) => countWhere({ status: { equals: s.value } }))]);
  const active = currentStatus(props.searchParams);
  const chips = [
    { key: 'ALL', label: pick(UI.all, lang), n: all, href: '/admin/collections/leads', current: !active },
    ...LEAD_STATUSES.map((s, i) => ({
      key: s.value,
      label: pick(LEAD_STATUS_COPY[s.value].label, lang),
      n: per[i] ?? 0,
      href: `/admin/collections/leads?where%5Bstatus%5D%5Bequals%5D=${s.value}`,
      current: active === s.value,
    })),
  ];
  return (
    <nav className="otn-filters" aria-label={pick(UI.quickFilters, lang)} data-testid="lead-quick-filters">
      {chips.map((c) => (
        <Link key={c.key} href={c.href} prefetch={false} className={`otn-filter otn-filter--${c.key}`} aria-current={c.current ? 'page' : undefined} data-status={c.key}>
          <span>{c.label}</span>
          <span className="otn-filter__n">{fmtCount(c.n)}</span>
        </Link>
      ))}
    </nav>
  );
}

/** The value of a `where[<field>][equals]` filter in the URL (flat, or rewritten to or[0][and][n]). */
function currentFilter(searchParams: Props['searchParams'], field: string): string | null {
  const re = new RegExp(`(^|\\[)${field}\\]\\[equals\\]$`);
  for (const [k, v] of Object.entries(searchParams ?? {})) if ((re.test(k) || k === `where[${field}][equals]`) && typeof v === 'string') return v;
  return null;
}

/**
 * R6: the same quick filters above the orders table (status + count), with the orders permissions. R10 (D5): two more
 * rows, by type (customer / contractor) and by source; each chip keeps the other two filters that are on.
 */
export async function OrderQuickFilters(props: Props) {
  const role = (props.user as { role?: string } | undefined)?.role;
  const lang = langOf(props.i18n?.language);
  const readable = !!props.permissions?.collections?.orders?.read && can(role, 'leads.read');
  if (!readable || !props.payload) return null;
  const countWhere = async (where?: Where) => (await props.payload!.count({ collection: 'orders', where, overrideAccess: true })).totalDocs;
  const [all, ...per] = await Promise.all([countWhere(), ...ORDER_STATUSES.map((s) => countWhere({ status: { equals: s.value } }))]);
  const [perType, perSource] = await Promise.all([
    Promise.all(CUSTOMER_TYPES.map((s) => countWhere({ customerType: { equals: s.value } }))),
    Promise.all(ORDER_SOURCES.map((s) => countWhere({ source: { equals: s.value } }))),
  ]);
  const active = { status: currentStatus(props.searchParams), customerType: currentFilter(props.searchParams, 'customerType'), source: currentFilter(props.searchParams, 'source') };
  const hrefWith = (patch: Partial<typeof active>) => {
    const q = Object.entries({ ...active, ...patch }).filter(([, v]) => v).map(([k, v]) => `where%5B${k}%5D%5Bequals%5D=${encodeURIComponent(v!)}`).join('&');
    return `/admin/collections/orders${q ? `?${q}` : ''}`;
  };
  const chips = [
    { key: 'ALL', label: pick(UI.all, lang), n: all, href: hrefWith({ status: null }), current: !active.status },
    ...ORDER_STATUSES.map((s, i) => ({ key: s.value, label: lang === 'ar' ? s.ar : s.en, n: per[i] ?? 0, href: hrefWith({ status: s.value }), current: active.status === s.value })),
  ];
  const row = (field: 'customerType' | 'source', list: ReadonlyArray<{ value: string; ar: string; en: string }>, counts: number[], allLabel: Pair, label: Pair, testId: string) => (
    <div className="otn-filters-group">
      <span className="otn-filters-group__label" aria-hidden="true">{pick(label, lang)}</span>
      <nav className="otn-filters" aria-label={pick(label, lang)} data-testid={testId}>
        <Link href={hrefWith({ [field]: null })} prefetch={false} className="otn-filter" aria-current={!active[field] ? 'page' : undefined} data-value="ALL">
          <span>{pick(allLabel, lang)}</span>
        </Link>
        {list.map((s, i) => (
          <Link key={s.value} href={hrefWith({ [field]: s.value })} prefetch={false} className="otn-filter" aria-current={active[field] === s.value ? 'page' : undefined} data-value={s.value}>
            <span>{lang === 'ar' ? s.ar : s.en}</span>
            <span className="otn-filter__n">{fmtCount(counts[i] ?? 0)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
  return (
    <>
      <nav className="otn-filters" aria-label={pick(UI.quickFilters, lang)} data-testid="order-quick-filters">
        {chips.map((c) => (
          <Link key={c.key} href={c.href} prefetch={false} className={`otn-filter otn-filter--${c.key}`} aria-current={c.current ? 'page' : undefined} data-status={c.key}>
            <span>{c.label}</span>
            <span className="otn-filter__n">{fmtCount(c.n)}</span>
          </Link>
        ))}
      </nav>
      {row('customerType', CUSTOMER_TYPES, perType, ORDER_R10.allTypes, ORDER_R10.filterType, 'order-type-filters')}
      {row('source', ORDER_SOURCES, perSource, ORDER_R10.allSources, ORDER_R10.filterSource, 'order-source-filters')}
    </>
  );
}
