import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import type { StorePrices } from '@/components/store.tsx';
import { issueBookingToken } from '@/lib/booking-token.ts';
import { GOVERNORATES } from '@/lib/store.ts';
import { CheckoutForm } from '@/components/store.tsx';
import { googleConfig } from '@/lib/customer.ts';
import { pageCustomer } from '@/lib/customer-server.ts';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };
const TITLE = { ar: 'إتمام الطلب', en: 'Checkout' } as const;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({ locale, path: '/checkout', title: TITLE[locale], noindex: true });
}

/** R5 checkout and thank-you; 404 unless the store is open and the privacy and returns texts are approved. */
export default async function CheckoutPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  if (!content.store.visible) notFound();
  const customer = content.store.accounts ? await pageCustomer() : null;
  const profile = customer ? Object.fromEntries(Object.entries({ name: customer.name, phone: customer.phone, email: customer.email, governorate: customer.governorate, area: customer.area, address: customer.address }).filter(([, v]) => typeof v === 'string' && v)) : null;
  const prices = Object.fromEntries(Object.entries(content.controllers).map(([m, c]) => [m, { priceEgp: c.priceEgp, available: c.available }])) as StorePrices;
  return (
    <section className="v2-section store-page" data-testid="checkout-page">
      <h1>{TITLE[locale]}</h1>
      <CheckoutForm
        locale={locale} prices={prices} governorates={GOVERNORATES} fees={content.store.fees as Record<string, number>} freeDelivery={content.store.freeDelivery}
        methods={content.store.methods} token={issueBookingToken()} privacyHref={`/${locale}/legal/privacy`} returnsHref={`/${locale}/legal/returns`}
        accounts={content.store.accounts} google={!!googleConfig()} signedIn={customer ? { email: customer.email } : null} profile={profile as Record<string, string> | null}
      />
    </section>
  );
}
