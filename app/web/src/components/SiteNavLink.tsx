'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
/** `exact` limits the active state to the page itself (used for index pages whose path prefixes others). */
export function SiteNavLink({ href, label, exact = false, className, testId }: { href: string; label: ReactNode; exact?: boolean; className?: string; testId?: string }) {
  const pathname = usePathname();
  const active = pathname === href || (!exact && pathname?.startsWith(`${href}/`));
  return <Link href={href} className={className} aria-current={active ? 'page' : undefined} data-testid={testId}>{label}</Link>;
}
