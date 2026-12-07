import type { ReactNode } from 'react';
import type { PrintLang } from '@/lib/print.ts';
import './print.css';

/**
 * The page box of the printable pages: A4 portrait, no browser margin (the sheets run edge to edge; the quote has its
 * own padding). Rendered only by these views, so it never changes how another admin page prints.
 */
export const PAGE_BOX = '@page { size: A4 portrait; margin: 0; }';

/**
 * A bare printable page (R10 E): no admin menu or top bar (the view is rendered without Payload's template), the
 * page's own language and direction, the screen-only print bar, then the A4 sheets.
 */
export function PrintFrame({ lang, bar, testId, children }: { lang: PrintLang; bar: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <div className="otp-print" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} data-testid={testId}>
      <style>{PAGE_BOX}</style>
      {bar}
      {children}
    </div>
  );
}

/** A screen message instead of the page (no access, not found, blocked). */
export function PrintMessage({ lang, testId, info = false, children }: { lang: PrintLang; testId: string; info?: boolean; children: ReactNode }) {
  return (
    <div className="otp-print" lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className={info ? 'otp-print-alert otp-print-alert--info' : 'otp-print-alert'} role="alert" data-testid={testId}>
        {children}
      </div>
    </div>
  );
}

/** The official wordmark, byte-for-byte (brand guardian: never redrawn, recoloured or mirrored, also in RTL). */
export function Wordmark({ surface, className }: { surface: 'navy' | 'white'; className: string }) {
  // navy page head: the light wordmark without descriptor (as the official sheets); white quote: the full light-surface lockup
  return surface === 'navy' ? (
    // eslint-disable-next-line @next/next/no-img-element -- the official logo file is shown byte-for-byte (brand guardian)
    <img className={className} src="/brand/otonom/assets/svg/wordmark_only_dark.svg" alt="OTONOM" width={820} height={162} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- the official logo file is shown byte-for-byte (brand guardian)
    <img className={className} src="/brand/otonom/assets/svg/primary_light.svg" alt="OTONOM IoT Solutions" width={820} height={217} />
  );
}
