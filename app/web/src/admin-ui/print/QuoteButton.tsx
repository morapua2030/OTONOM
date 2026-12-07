'use client';
import { useDocumentInfo, useFormFields, useTranslation } from '@payloadcms/ui';
import { quoteHref } from '@/lib/print-paths.ts';
import { langOf, type AdminLang } from '../copy.ts';
import { Icon } from '../icons.tsx';
import './print.css';

const WORDS = {
  label: { ar: 'عرض سعر', en: 'Quote' },
  other: { ar: 'English', en: 'عربي' },
  pending: { ar: 'عرض السعر مقفول لحد ما المالك يوافق على الخصم أو يرفضه.', en: 'The quote is locked until the owner approves or rejects the discount.' },
} as const;

/**
 * R10 (E2): «عرض سعر» / "Quote" on an order. Opens the printable quote in a new tab, in the admin language, with a
 * small link to the other language. Disabled, with a note, while the order's extra discount waits for the owner
 * (the quote page refuses it too). Display only: the page re-checks the session, MFA and `leads.read`.
 */
export function QuoteButton({ orderId, discountStatus, lang }: { orderId: string | number | null | undefined; discountStatus?: string | null; lang?: AdminLang }) {
  const { i18n } = useTranslation();
  const l: AdminLang = lang ?? langOf(i18n.language);
  if (orderId === null || orderId === undefined || orderId === '') return null;
  const other: AdminLang = l === 'ar' ? 'en' : 'ar';
  if (discountStatus === 'pending') {
    const noteId = `otp-quote-note-${orderId}`;
    return (
      <div className="otp-quote-action" data-testid="order-quote-action">
        <button type="button" className="otn-btn otn-btn--outline" disabled aria-describedby={noteId} data-testid="order-quote">
          <Icon name="form" />
          <span>{WORDS.label[l]}</span>
        </button>
        <p id={noteId} className="otp-quote-action__note" data-testid="order-quote-blocked">{WORDS.pending[l]}</p>
      </div>
    );
  }
  return (
    <div className="otp-quote-action" data-testid="order-quote-action">
      <a className="otn-btn otn-btn--outline" href={quoteHref(orderId, l)} target="_blank" rel="noopener noreferrer" data-testid="order-quote">
        <Icon name="form" />
        <span>{WORDS.label[l]}</span>
      </a>
      <a className="otp-quote-action__alt" href={quoteHref(orderId, other)} target="_blank" rel="noopener noreferrer" lang={other} data-testid="order-quote-alt">
        {WORDS.other[l]}
      </a>
    </div>
  );
}

/**
 * The same button as a Payload `ui` field on the order page (optional): it reads the order id and the stored discount
 * status from the form. `{ name: 'quote', type: 'ui', admin: { components: { Field: '/admin-ui/print/QuoteButton#QuoteField' } } }`
 */
export function QuoteField() {
  const { id } = useDocumentInfo();
  const discountStatus = useFormFields(([fields]) => fields?.discountStatus?.value) as string | undefined;
  return <QuoteButton orderId={id} discountStatus={discountStatus} />;
}
