import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { ControllerRows } from '@/components/products.tsx';
import { SwashText } from '@/components/v2.tsx';
import { Bidi, isolateText } from '@/components/bidi.tsx';
import { SmartProductSelector } from '@/components/SmartProductSelector.tsx';
import { loadSiteContent } from '@/lib/site-content.ts';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';
import { WHO_WE_ARE } from '@/lib/who-we-are.ts';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({
    locale,
    path: '/products',
    title: locale === 'ar' ? 'كنترولرات OTONOM' : 'OTONOM smart controllers',
    description: locale === 'ar' ? 'قارن كنترولرات OTONOM 16R و6R و4R بصور المنتجات الحقيقية وعدد القنوات المؤكد.' : 'Compare OTONOM 16R, 6R and 4R controllers using genuine product imagery and confirmed channel counts.',
  });
}

export default async function ProductsPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  const store = content.store.visible ? Object.fromEntries(Object.entries(content.controllers).map(([m, c]) => [m, { priceEgp: c.priceEgp, available: c.available }])) : null;
  return (
    <>
      <section className="v2-page-head products-intro">
        <span className="v2-eyebrow"><Bidi text={WHO_WE_ARE[locale]} locale={locale} /></span>
        <h1><SwashText text={locale === 'ar' ? 'كنترولر لكل مساحة.' : 'One controller for every room size.'} word={locale === 'ar' ? 'مساحة.' : 'controller'} locale={locale} /></h1>
        <a className="btn secondary sim-entry-btn" href={`/${locale}/try`} data-testid="sim-entry">{SIM_ENTRY[locale].cta}</a>
      </section>
      <section className="v2-section product-list-section" aria-labelledby="product-list-title">
        <h2 id="product-list-title" className="sr-only">{isolateText(locale === 'ar' ? '16R و6R و4R' : '16R, 6R and 4R', locale)}</h2>
        <ControllerRows locale={locale} store={store} />
      </section>
      <section className="v2-section product-selector-section" aria-labelledby="product-selector-title">
        <div className="v2-section-head">
          <span className="v2-eyebrow">{locale === 'ar' ? 'اختار الكنترولر' : 'Pick a controller'}</span>
          <h2 id="product-selector-title">{locale === 'ar' ? 'محتاج كام قناة؟' : 'How many channels do you need?'}</h2>
        </div>
        {/* R9 (H): the store prices (only while the store is open) let the calculator name the controller-alone price */}
        <SmartProductSelector locale={locale} packages={content.packages} contact={{ whatsappE164: content.contact.whatsappE164 }} controllerPrices={store ? Object.fromEntries(Object.entries(store).map(([m, c]) => [m, c.available ? c.priceEgp : null])) : null} />
      </section>
    </>
  );
}
