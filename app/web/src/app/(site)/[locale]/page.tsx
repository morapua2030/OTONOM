import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { organizationJsonLd, pageMetadata, summarise } from '@/lib/seo.ts';
import { JsonLd } from '@/components/json-ld.tsx';
import { SITE_URL } from '@/lib/server.ts';
import { HomeMix, HOME_MIX } from '@/components/home-mix.tsx';
import { loadSiteContent } from '@/lib/site-content.ts';

export const dynamic = 'force-dynamic';

type P = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  // R9: the home tab title is absolute, brand first: «OTONOM — بيتك ومشروعك، شغّالين بذكاء.»
  return pageMetadata({ locale, path: '/', title: `OTONOM — ${HOME_MIX.title[locale]}`, absoluteTitle: true, description: summarise(HOME_MIX.lead[locale]) });
}

export default async function Home({ params }: P) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const content = await loadSiteContent();
  // R9: Organization JSON-LD; telephone and address come from the published contact settings (built-in defaults otherwise).
  const org = organizationJsonLd({ siteUrl: SITE_URL, locale, telephone: content.contact.phoneE164, address: content.contact.address[locale] });
  return <><JsonLd data={org} /><HomeMix locale={locale as Locale} packages={content.packages} routines={content.routines} /></>;
}
