import type { ServerProps } from 'payload';
import { can } from '@otonom/domain';
import { CONTRACTOR_V as V, langOf, pick } from '../copy.ts';
import { Icon } from '../icons.tsx';

/**
 * Above the contractors table (R10, C4): the owner's CSV export, like the orders export (same permission, same safe
 * cells). Other roles see nothing here; the endpoint checks the permission again on every download.
 */
export function ContractorsListTools(props: ServerProps) {
  const role = (props.user as { role?: string } | undefined)?.role;
  if (!can(role, 'leads.export')) return null;
  const lang = langOf(props.i18n?.language);
  return (
    <div className="otn-lead-top__actions otn-list-tools" data-testid="contractors-tools">
      <a className="otn-btn otn-btn--outline" href="/api/contractors-export" download data-testid="contractors-export">
        <Icon name="report" />
        <span>{pick(V.export, lang)}</span>
      </a>
    </div>
  );
}
