'use client';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import { SMART_HOME_PACKAGES, type SmartHomePackageId } from '@/lib/smart-home-packages.ts';
import { Bidi } from './bidi.tsx';
import { BookingPackageContext } from './booking-package.ts';
import { BUILTIN_CONTACT, bookVisitMessage, EXTERNAL_LINK, phoneDisplay, telHref, whatsappHref } from '@/lib/contact.ts';

type Choice = SmartHomePackageId | 'unsure' | null;
const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);

/**
 * Design v2 "04 Contact" (DR-101), R9 (B3): the package is chosen ONCE, at the top (a `?package=` link preselects it).
 * Under it, with `form` (the booking form, rendered by the page only when privacy is approved AND intake is enabled,
 * owner 2026-11-04), two options: «ابعت على واتساب» (the prefilled message names the package) and «سيب رقمك ونكلمك»
 * (the form, which sends the package chosen above, through BookingPackageContext), with the Call button under both.
 * Without the form: the package choice, Call and WhatsApp (the form code is not loaded).
 */
export function ContactBooking({
  locale,
  initialPackage,
  contact = BUILTIN_CONTACT,
  packages = SMART_HOME_PACKAGES.map((entry) => ({ id: entry.id, label: entry.name.en })),
  form = null,
}: {
  locale: Locale;
  initialPackage: SmartHomePackageId | null;
  contact?: { phoneE164: string; whatsappE164: string };
  packages?: Array<{ id: SmartHomePackageId; label: string }>;
  /** The booking form element; it must name itself with aria-labelledby="book-form-title". */
  form?: ReactNode;
}) {
  const [choice, setChoice] = useState<Choice>(initialPackage);
  const chipRow = useRef<HTMLDivElement>(null);
  const message = bookVisitMessage(locale, choice === 'unsure' ? null : choice);
  const chips: Array<{ id: Exclude<Choice, null>; label: string }> = [
    ...packages,
    { id: 'unsure', label: tx(locale, 'مش متأكد', 'Not sure yet') },
  ];
  const picked = useMemo(
    () => ({
      pkg: choice ?? '',
      focusPicker: () => {
        const target = chipRow.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? chipRow.current?.querySelector<HTMLButtonElement>('button');
        target?.focus();
        target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      },
    }),
    [choice],
  );
  const Label = form ? 'h2' : 'p';
  const chipGroup = (
    <div role="group" aria-labelledby="contact-package-label" className="v2-contact-chips" data-testid="contact-package">
      <Label id="contact-package-label" className={form ? 'booking-option-title' : 'v2-entry-label'}>{tx(locale, 'اختار الباقة', 'Choose a package')}</Label>
      <div className="v2-chip-row" ref={chipRow}>
        {chips.map((chip) => (
          <button type="button" className="v2-chip" key={chip.id} aria-pressed={choice === chip.id} onClick={() => setChoice(chip.id)} lang={chip.id === 'unsure' ? locale : 'en'} data-testid={`contact-package-${chip.id}`}>
            {chip.label}
          </button>
        ))}
      </div>
    </div>
  );
  const whatsappCard = (
    <a className="v2-contact-card is-whatsapp" href={whatsappHref(message, contact.whatsappE164)} {...EXTERNAL_LINK} data-testid="contact-whatsapp">
      <span className="v2-contact-card-title">{tx(locale, 'واتساب', 'WhatsApp')}</span>
      <span className="v2-contact-preview"><span>{tx(locale, 'الرسالة: ', 'Message: ')}</span><Bidi text={message} locale={locale} /></span>
    </a>
  );

  if (form) {
    return (
      <BookingPackageContext.Provider value={picked}>
        <div className="booking-layout" data-testid="contact-options">
          <section className="booking-option r9-booking-step">{chipGroup}</section>
          <div className="booking-options">
            <section className="booking-option" aria-labelledby="book-whatsapp-title" data-testid="option-whatsapp">
              <h2 id="book-whatsapp-title" className="booking-option-title">{tx(locale, 'ابعت على واتساب', 'Send on WhatsApp')}</h2>
              {whatsappCard}
            </section>
            <section className="booking-option" aria-labelledby="book-form-title" data-testid="option-form">
              <h2 id="book-form-title" className="booking-option-title">{tx(locale, 'سيب رقمك ونكلمك', 'Leave your number and we’ll call you')}</h2>
              {form}
            </section>
          </div>
          <a className="btn secondary booking-call" href={telHref(contact.phoneE164)} data-testid="contact-call">
            {tx(locale, 'كلّمنا', 'Call us')} <span dir="ltr">{phoneDisplay(contact.phoneE164)}</span>
          </a>
        </div>
      </BookingPackageContext.Provider>
    );
  }

  return (
    <div className="v2-contact-side" data-testid="contact-booking">
      {chipGroup}
      <div className="v2-contact-cards">
        <a className="v2-contact-card" href={telHref(contact.phoneE164)}>
          <span className="v2-contact-card-title">{tx(locale, 'كلّمنا', 'Call us')}</span>
          <span className="v2-contact-number" dir="ltr">{phoneDisplay(contact.phoneE164)}</span>
        </a>
        {whatsappCard}
      </div>
    </div>
  );
}
