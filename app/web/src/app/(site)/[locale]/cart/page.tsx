import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import type { StorePrices } from '@/components/store.tsx';
import { CartView } from '@/components/store.tsx';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };
const TITLE = { ar: 'السلة', en: 'Cart' } as const;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({ locale, path: '/cart', title: TITLE[locale], noindex: true });
}

/** R5 cart (client-side); 404 unless the store is open and the privacy and returns texts are approved. */
export default async function CartPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  if (!content.store.visible) notFound();
  const prices = Object.fromEntries(Object.entries(content.controllers).map(([m, c]) => [m, { priceEgp: c.priceEgp, available: c.available }])) as StorePrices;
  return (
    <section className="v2-section store-page" data-testid="cart-page">
      <h1>{TITLE[locale]}</h1>
      <CartView locale={locale} prices={prices} />
    </section>
  );
}
