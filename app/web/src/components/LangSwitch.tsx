'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BUILDER_QUERY_EVENT } from '../lib/builder-query.ts';
import { localeSwitchHref } from '../lib/locale-switch.ts';

const words = (text: string) => text.toLowerCase().split(/[\s\p{P}]+/u).filter(Boolean);

/**
 * The link's accessible name always contains its visible text as whole words (WCAG 2.5.3; axe
 * label-content-name-mismatch compares words): "EN" with the name "English" becomes "EN — English", "عربي" with
 * "العربية" becomes "عربي — العربية"; a name that already contains the text's words in order is kept.
 */
export function langSwitchName(label: string, name?: string): string | undefined {
  if (!name) return name;
  const have = words(name);
  const need = words(label);
  const contained = have.some((_, i) => need.every((word, j) => have[i + j] === word));
  return contained ? name : `${label} — ${name}`;
}

/** Switches to the same page in the other locale, keeping only allow-listed state (see `localeSwitchHref`). */
export function LangSwitch({ locale, label, name, className }: { locale: 'ar' | 'en'; label: string; name?: string; className?: string }) {
  const pathname = usePathname() ?? `/${locale}`;
  const other = locale === 'ar' ? 'en' : 'ar';
  const [href, setHref] = useState(() => localeSwitchHref(pathname, '', '', other));
  useEffect(() => {
    const sync = () => setHref(localeSwitchHref(pathname, location.search, location.hash, other));
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    window.addEventListener('otonom:portfolio-query', sync);
    window.addEventListener(BUILDER_QUERY_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('otonom:portfolio-query', sync);
      window.removeEventListener(BUILDER_QUERY_EVENT, sync);
    };
  }, [pathname, other]);
  return (
    <a href={href} lang={other} hrefLang={other} aria-label={langSwitchName(label, name)} className={className}>
      {label}
    </a>
  );
}
