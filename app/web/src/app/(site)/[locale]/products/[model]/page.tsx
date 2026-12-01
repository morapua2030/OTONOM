import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata, productJsonLd, productShareImage } from '@/lib/seo.ts';
import { JsonLd } from '@/components/json-ld.tsx';
import { SITE_URL } from '@/lib/server.ts';
import { ProductV3 } from '@/components/v3-pages.tsx';
import { SITE_COPY } from '@/lib/site-copy.ts';
import { productByModel } from '@/lib/products.ts';
import { loadSiteContent } from '@/lib/site-content.ts';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string; model: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale, model } = await params;
  const product = productByModel(model);
  if (!isLocale(locale) || !product) return {};
  const copy = SITE_COPY[locale].prod[product.model.toUpperCase() as '16R' | '4R' | '6R'];
  // R9: the controller's own share image (photo on white with its name, scripts/product-share-images.ts)
  return pageMetadata({ locale, path: `/products/${model}`, title: copy.h1, description: copy.line, image: { url: productShareImage(product.model), alt: product.name } });
}

export default async function ProductPage({ params }: P) {
  const { locale: value, model } = await params;
  const product = productByModel(model);
  if (!isLocale(value) || !product) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  const c = content.controllers[product.model];
  // R9: Product JSON-LD; the offer only when the page itself shows the price (store open, price set in the admin).
  const copy = SITE_COPY[locale].prod[product.model.toUpperCase() as '16R' | '4R' | '6R'];
  const ld = productJsonLd({ siteUrl: SITE_URL, locale, model: product.model, name: product.name, description: copy.line, image: c?.photo?.url ?? product.image, priceEgp: content.store.visible ? (c?.priceEgp ?? null) : null, available: !!c?.available });
  return <><JsonLd data={ld} /><ProductV3 locale={locale} model={product.model} photo={c?.photo ?? null} store={content.store.visible ? { priceEgp: c?.priceEgp ?? null, available: !!c?.available } : null} /></>;
}
