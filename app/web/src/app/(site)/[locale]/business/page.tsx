import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { INNER } from '@/lib/site-copy-inner.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import { BusinessV3 } from '@/components/v3-pages.tsx';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = INNER[locale];
  return pageMetadata({ locale, path: '/business', title: t.bizEyebrow, description: t.biz.lead });
}

/**
 * R9 (C3): one business page («للشركات» / "For businesses") with #developers and #contractors. The old
 * /business/developers, /business/contractors and /business/partners answer a 308 to these anchors (lib/deployment.ts).
 */
export default async function BusinessPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  // the published contact settings (WhatsApp, phone) apply to the links on this page
  await loadSiteContent();
  return <BusinessV3 locale={value as Locale} />;
}
