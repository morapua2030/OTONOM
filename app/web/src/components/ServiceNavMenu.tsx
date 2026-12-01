'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import { closeDetailsOnEscape } from './EscapableDetails.tsx';

type LinkItem = { title: string; href: string };

/** Desktop «الخدمات» dropdown. R9: it also closes on a link tap and on a tap outside it (the header stays mounted). */
export function ServiceNavMenu({ locale, label, items }: { locale: Locale; label: string; items: readonly LinkItem[] }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  const base = `/${locale}/services`;
  const active = pathname === base || pathname.startsWith(`${base}/`);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const el = ref.current;
      if (el?.open && event.target instanceof Node && !el.contains(event.target)) el.open = false;
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, []);
  const close = () => { if (ref.current) ref.current.open = false; };
  return (
    <details ref={ref} className="service-nav-menu" onKeyDown={closeDetailsOnEscape}>
      <summary aria-current={active ? 'page' : undefined}>{label}</summary>
      <div className="service-nav-panel">
        <Link href={base} aria-current={pathname === base ? 'page' : undefined} onClick={close}>{locale === 'ar' ? 'كل الخدمات' : 'All services'}</Link>
        {items.map((item) => {
          const href = `/${locale}${item.href}`;
          return <Link href={href} aria-current={pathname === href ? 'page' : undefined} key={item.href} onClick={close}>{item.title}</Link>;
        })}
      </div>
    </details>
  );
}
