'use client';
import { useTranslation } from '@payloadcms/ui';
import { langOf, ORDER_R10, pick } from '../copy.ts';

/** R10 (D5): «النوع» in the orders list: a «مقاول» chip for a contractor order, plain «عميل» otherwise. */
export function OrderTypeCell({ cellData }: { cellData?: unknown }) {
  const { i18n } = useTranslation();
  const lang = langOf(i18n.language);
  if (cellData === 'contractor') {
    return (
      <span className="otn-badge otn-badge--contractor" data-testid="order-type-chip" data-type="contractor">
        {pick(ORDER_R10.contractorChip, lang)}
      </span>
    );
  }
  return <span className="otn-type-plain" data-type="customer">{pick(ORDER_R10.customerWord, lang)}</span>;
}
