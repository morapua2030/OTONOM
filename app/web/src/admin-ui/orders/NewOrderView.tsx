import type { AdminViewServerProps } from 'payload';
import { redirect } from 'next/navigation';
import { can } from '@otonom/domain';
import { mfaOk } from '@/lib/access.ts';
import { GOVERNORATES, PAYMENT_METHODS } from '@/lib/store.ts';
import { TEAM_SOURCES } from '@/lib/order-pricing.ts';
import { CONTRACTOR_TYPES } from '@/collections/Contractors.ts';
import { AdminPage } from '../AdminPage.tsx';
import { langOf, NEW_ORDER, PAGE, pick } from '../copy.ts';
import { NewOrderForm } from './NewOrderForm.tsx';

/**
 * R10 (D2) «طلبية جديدة» (`/admin/new-order`, `?contractor=<id>` preselects one): for the roles that work orders
 * (leads.write). The page holds no price: the form fetches the unit prices from GET /api/staff-orders/options and
 * saves through POST /api/staff-orders, which prices the order again on the server.
 */
export function NewOrderView(props: AdminViewServerProps) {
  const u = props.initPageResult.req.user as (Parameters<typeof mfaOk>[0] & { role?: string }) | null;
  // custom views are not covered by Payload's admin-access redirect: mirror it (same rule as components/admin/shell.tsx)
  if (!u) redirect('/admin/login');
  if (!mfaOk(u)) redirect('/admin/unauthorized');
  const lang = langOf(props.initPageResult.req.i18n?.language);
  const allowed = can(u?.role, 'leads.write');
  const raw = props.searchParams?.contractor;
  const contractor = typeof raw === 'string' && /^\d{1,12}$/.test(raw) ? raw : null;
  return (
    <AdminPage {...props} title={pick(PAGE.newOrder.name, lang)} line={pick(PAGE.newOrder.line, lang)} testId="new-order-page">
      {allowed ? (
        <NewOrderForm
          lang={lang}
          initialContractor={contractor}
          governorates={GOVERNORATES.map((g) => ({ value: g.value, label: g[lang] }))}
          sources={TEAM_SOURCES.map((s) => ({ value: s.value, label: s[lang] }))}
          methods={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m[lang] }))}
          contractorTypes={CONTRACTOR_TYPES.map((t) => ({ value: t.value, label: t[lang] }))}
        />
      ) : (
        <p className="otn-empty" data-testid="no-access" role="alert">{pick(NEW_ORDER.noAccess, lang)}</p>
      )}
    </AdminPage>
  );
}
