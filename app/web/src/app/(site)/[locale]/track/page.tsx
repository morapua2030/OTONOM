import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import { GOVERNORATES } from '@/lib/store.ts';
import { trackView } from '@/lib/customer.ts';
import { signedOrder } from '@/lib/customer-server.ts';
import { TrackForm, TrackResult, type TrackData } from '@/components/track.tsx';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const TITLE = { ar: 'تابع طلبك', en: 'Track your order' } as const;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({ locale, path: '/track', title: TITLE[locale], noindex: true });
}

/** R6 «تابع طلبك»: a signed link (?c=&t=) opens the result directly; otherwise code + mobile. Store gate only. */
export default async function TrackPage({ params, searchParams }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  if (!content.store.visible) notFound();
  const q = await searchParams;
  const c = typeof q.c === 'string' ? q.c : '';
  const order = c && typeof q.t === 'string' ? await signedOrder(c, q.t) : null;
  return (
    <section className="v2-section store-page track-page" data-testid="track-page">
      <h1>{TITLE[locale]}</h1>
      {order ? (
        <TrackResult data={trackView(order) as TrackData} locale={locale} governorates={GOVERNORATES} />
      ) : (
        <TrackForm locale={locale} governorates={GOVERNORATES} initialCode={/^ORD-\d{4}-[A-Z0-9]{6}$/.test(c) ? c : ''} />
      )}
    </section>
  );
}
