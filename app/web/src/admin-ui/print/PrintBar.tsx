'use client';
import { useEffect } from 'react';

type BarLink = { href: string; label: string; lang?: string; testId?: string };

/**
 * The screen-only bar of a printable page (hidden in print): «اطبع / احفظ PDF» and links (the other language, the
 * other list). With `auto`, the browser's print dialog opens ONCE after the fonts and photos are in (the browser does
 * the Arabic shaping; "Save as PDF" makes the file). `?print=0` turns that off. `title` names the saved PDF.
 */
export function PrintBar({ label, auto = false, title, links = [], disabled = false }: { label: string; auto?: boolean; title?: string; links?: BarLink[]; disabled?: boolean }) {
  useEffect(() => {
    if (title) document.title = title;
    if (!auto || disabled) return;
    const w = window as Window & { __otnPrinted?: boolean };
    if (w.__otnPrinted) return; // once per page load (also under React's double effects in development)
    w.__otnPrinted = true;
    const images = Array.from(document.images)
      .filter((img) => !img.complete)
      .map((img) => new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      }));
    const ready = Promise.all([document.fonts ? document.fonts.ready.then(() => undefined, () => undefined) : undefined, ...images]);
    const atMost = new Promise<void>((resolve) => setTimeout(resolve, 4000));
    void Promise.race([ready, atMost]).then(() => window.print());
  }, [auto, disabled, title]);

  return (
    <div className="otp-print-bar" data-testid="print-bar">
      <button type="button" className="otp-print-bar__btn" onClick={() => window.print()} disabled={disabled} data-testid="print-now">
        {label}
      </button>
      {links.map((l) => (
        <a key={l.href} className="otp-print-bar__link" href={l.href} lang={l.lang} data-testid={l.testId}>
          {l.label}
        </a>
      ))}
    </div>
  );
}
