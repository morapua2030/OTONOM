import type { Metadata } from 'next';
import type { Locale } from './i18n.ts';
import { publicMarketingOnly } from './deployment.ts';

/** Bidi control characters: LRM, RLM, LRE/RLE/PDF/LRO/RLO and LRI/RLI/FSI/PDI. */
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/g;

/**
 * Plain text for <title>, meta description, Open Graph and Twitter text: no bidi control characters and single
 * spaces. Search results, tabs and share cards show these strings outside the page, where invisible marks render as
 * stray spaces or boxes; bidi isolation stays in the visible page body (<Bidi>, <Ltr>).
 */
export function metaText(text: string): string {
  return text.replace(BIDI_CONTROLS, '').replace(/\s+/g, ' ').trim();
}

/** Link-preview images are 1200x630 (Open Graph / X large card). */
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;
const DEFAULT_SHARE_IMAGE = '/brand/otonom/assets/og/og-card-1200x630.png';
/** R9: each controller's own share image (product photo on white with its name), made by scripts/product-share-images.ts. */
export const productShareImage = (model: string) => `/products/share/otonom-${model}-1200x630.png`;

/**
 * Per-page metadata: localized title/description, canonical and reciprocal hreflang for the SAME path in both locales.
 * Robots stay noindex/nofollow while the site is a non-public preview (public launch needs owner + legal approval).
 */
export function pageMetadata(o: { locale: Locale; path: string; title: string; description?: string | null; noindex?: boolean; absoluteTitle?: boolean; image?: { url: string; alt: string } }): Metadata {
  const p = o.path === '/' ? '' : o.path;
  const title = metaText(o.title);
  const description = o.description ? metaText(o.description) || undefined : undefined;
  const noindex = o.noindex ?? !publicMarketingOnly();
  const canonical = `/${o.locale}${p}`;
  const image = o.image ?? { url: DEFAULT_SHARE_IMAGE, alt: 'OTONOM — IoT Solutions' };
  return {
    // R9: the home tab title is absolute ("OTONOM — …"); every other page keeps the layout template ("… — OTONOM").
    title: o.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical,
      languages: { ar: `/ar${p}`, en: `/en${p}`, 'x-default': `/ar${p}` },
    },
    // og:url is the canonical URL of this page in this locale (made absolute by the layout's metadataBase).
    openGraph: { title, description, url: canonical, locale: o.locale === 'ar' ? 'ar_EG' : 'en_US', alternateLocale: o.locale === 'ar' ? 'en_US' : 'ar_EG', type: 'website', images: [{ url: image.url, ...SHARE_IMAGE_SIZE, alt: metaText(image.alt) }] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
    robots: { index: !noindex, follow: !noindex },
  };
}

/** First sentence (max ~160 chars) of a body text, used as the meta description fallback. */
export function summarise(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  const first = text.split(/(?<=[.!?؟。])\s/)[0] ?? text;
  return first.length > 160 ? `${first.slice(0, 157)}…` : first;
}

/** Absolute URL on the site origin for a site path (JSON-LD needs absolute URLs; metadataBase does not apply there). */
export const absoluteUrl = (siteUrl: string, sitePath: string) => new URL(sitePath, siteUrl).toString();

type JsonLd = Record<string, unknown>;

/**
 * schema.org Product for a controller page (R9). The offer is listed only with a price from the site's product data;
 * availability follows the admin "available" switch. All text is plain (no bidi controls).
 */
export function productJsonLd(o: { siteUrl: string; locale: Locale; model: string; name: string; description: string; image: string; priceEgp: number | null; available: boolean }): JsonLd {
  const url = absoluteUrl(o.siteUrl, `/${o.locale}/products/${o.model}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: metaText(o.name),
    image: absoluteUrl(o.siteUrl, o.image),
    description: metaText(o.description),
    brand: { '@type': 'Brand', name: 'OTONOM' },
    url,
    ...(o.priceEgp !== null && Number.isFinite(o.priceEgp)
      ? { offers: { '@type': 'Offer', priceCurrency: 'EGP', price: String(o.priceEgp), availability: o.available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', url } }
      : {}),
  };
}

/** schema.org Organization for the home page (R9): logo = the official primary_light PNG, contact from the site content. */
export function organizationJsonLd(o: { siteUrl: string; locale: Locale; telephone: string; address: string }): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'OTONOM',
    url: absoluteUrl(o.siteUrl, `/${o.locale}`),
    logo: absoluteUrl(o.siteUrl, '/brand/otonom/assets/png/primary_light.png'),
    telephone: o.telephone,
    address: { '@type': 'PostalAddress', streetAddress: metaText(o.address), addressCountry: 'EG' },
  };
}

/** JSON for a <script type="application/ld+json"> body: "<" is escaped so no text can close the script element. */
export const jsonLdText = (data: JsonLd) => JSON.stringify(data).replace(/</g, '\\u003c');
