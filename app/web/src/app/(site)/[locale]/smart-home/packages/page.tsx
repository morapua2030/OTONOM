import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { SmartHomePackages } from '@/components/SmartHomePackages.tsx';
import { loadSiteContent } from '@/lib/site-content.ts';
import { Bidi, isolateText } from '@/components/bidi.tsx';
import { SwashText } from '@/components/v2.tsx';
import { TrustLine } from '@/components/trust-line.tsx';
import { WHO_WE_ARE } from '@/lib/who-we-are.ts';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({
    locale,
    path: '/smart-home/packages',
    title: locale === 'ar' ? 'باقات OTONOM للمنزل الذكي' : 'OTONOM smart-home packages',
    description: locale === 'ar'
      ? 'قارن باقات Premium وPlus وEssential: كل باقة فيها إيه وسعرها كام.'
      : 'Compare the Premium, Plus and Essential packages: what each one includes and its price.',
  });
}

export default async function SmartHomePackagesPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  return (
    <>
      <nav className="breadcrumbs" aria-label={locale === 'ar' ? 'مسار الصفحة' : 'Breadcrumb'}>
        <a href={`/${locale}`}>{locale === 'ar' ? 'الرئيسية' : 'Home'}</a>
        <a href={`/${locale}/services/smart-home-automation`}>{locale === 'ar' ? 'المنزل الذكي' : 'Smart home'}</a>
        <span aria-current="page">{locale === 'ar' ? 'الباقات' : 'Packages'}</span>
      </nav>
      <section className="v2-page-head package-hero">
        {/* R9 (E2): who we are, instead of the old «OTONOM Smart Home» year kicker */}
        <span className="v2-eyebrow"><Bidi text={WHO_WE_ARE[locale]} locale={locale} /></span>
        <h1><SwashText text={locale === 'ar' ? 'باقات المنزل الذكي' : 'Smart Home Packages'} word={locale === 'ar' ? 'باقات' : 'Packages'} locale={locale} /></h1>
        <p className="v2-lead"><Bidi text={locale === 'ar' ? '3 باقات، وكل باقة بسعرها.' : '3 packages, each with its price.'} locale={locale} /></p>
        {/* R9 (E1): the promise line under the page title */}
        <TrustLine locale={locale} variant="packages" />
      </section>
      <section className="v2-section" aria-labelledby="package-list-title">
        <h2 id="package-list-title" className="sr-only">{isolateText(locale === 'ar' ? 'Premium وPlus وEssential' : 'Premium, Plus and Essential', locale)}</h2>
        <SmartHomePackages locale={locale} comparison packages={content.packages} />
      </section>
    </>
  );
}
