import type { ServerProps } from 'payload';
import { Link } from '@payloadcms/ui';
import { can } from '@otonom/domain';
import { mfaOk } from '@/lib/access.ts';
import { langOf, ORDER_R10, pick } from '../copy.ts';
import { Icon } from '../icons.tsx';

/** R10 (D2): «طلبية جديدة» above the orders list, for the roles that can work orders (leads.write). Navigation only. */
export function NewOrderButton(props: ServerProps) {
  const u = props.user as (Parameters<typeof mfaOk>[0] & { role?: string }) | undefined;
  if (!u || !mfaOk(u) || !can(u.role, 'leads.write')) return null;
  const lang = langOf(props.i18n?.language);
  return (
    <div className="otn-orders-top">
      <Link href="/admin/new-order" prefetch={false} className="otn-btn otn-btn--primary" data-testid="new-order-button">
        <Icon name="plus" />
        <span>{pick(ORDER_R10.newOrder, lang)}</span>
      </Link>
    </div>
  );
}
