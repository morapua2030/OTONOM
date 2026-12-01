import type { Locale } from '@/lib/i18n.ts';
import { Bidi } from './bidi.tsx';

/**
 * R9 (E1): the promise line. Every part is a fact already on the site: the returns page (5-year warranty on the
 * 4R/6R/16R boards, 14-day returns), checkout (free delivery, cash on delivery) and the packages (installation included).
 * Do not add a promise here that is not on the site. Every variant links to the returns and warranty page.
 */
export type TrustLineVariant = 'packages' | 'controller' | 'short';

export const TRUST_LINE: Record<TrustLineVariant, Record<Locale, readonly string[]>> = {
  packages: {
    ar: ['ضمان 5 سنين على الكنترولرات', 'استرجاع خلال 14 يوم', 'توصيل مجاني', 'التركيب مشمول في الباقة'],
    en: ['5-year warranty on controllers', '14-day returns', 'Free delivery', 'Installation included'],
  },
  controller: {
    ar: ['ضمان 5 سنين', 'استرجاع خلال 14 يوم', 'توصيل مجاني', 'الدفع عند الاستلام'],
    en: ['5-year warranty', '14-day returns', 'Free delivery', 'Cash on delivery'],
  },
  short: {
    ar: ['ضمان 5 سنين', 'استرجاع 14 يوم', 'توصيل مجاني'],
    en: ['5-year warranty', '14-day returns', 'Free delivery'],
  },
};

export const trustLineText = (variant: TrustLineVariant, locale: Locale) => TRUST_LINE[variant][locale].join(' · ');

export function TrustLine({ locale, variant, className }: { locale: Locale; variant: TrustLineVariant; className?: string }) {
  return (
    <p className={['trust-line', `trust-line-${variant}`, className].filter(Boolean).join(' ')} data-testid="trust-line" data-variant={variant}>
      <a href={`/${locale}/legal/returns`}>
        <span className="trust-line-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
        </span>
        <Bidi text={trustLineText(variant, locale)} locale={locale} />
      </a>
    </p>
  );
}
