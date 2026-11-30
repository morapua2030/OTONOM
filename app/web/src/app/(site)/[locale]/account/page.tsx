import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import { egp, GOVERNORATES } from '@/lib/store.ts';
import { googleConfig, trackPath } from '@/lib/customer.ts';
import { customerOrders, pageCustomer } from '@/lib/customer-server.ts';
import { AccountPanel, CustomerLogin, type AccountOrder } from '@/components/account.tsx';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const TITLE = { ar: 'حسابي', en: 'My account' } as const;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({ locale, path: '/account', title: TITLE[locale], noindex: true });
}

/**
 * R6 «حسابي»: optional; shown only when the store is open AND the OWNER approved the privacy «الحسابات» part.
 * Signed out: sign in (e-mail code or Google). Signed in (R8 layout): account card, my orders (code, Cairo date, status,
 * total and the signed «تابع طلبك» link, the same link the thank-you page and the order e-mail give), saved details,
 * sign out, delete.
 */
export default async function AccountPage({ params, searchParams }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  if (!content.store.accounts) notFound();
  const customer = await pageCustomer();
  const q = await searchParams;
  const tx = (ar: string, en: string) => (locale === 'ar' ? ar : en);
  if (!customer) {
    return (
      <section className="v2-section store-page account-page" data-testid="account-page">
        <h1>{tx('ادخل لحسابك', 'Sign in')}</h1>
        <p>{tx('الحساب اختياري: تقدر تطلب من غير حساب. بنبعتلك كود على الإيميل، من غير كلمة سر.', 'An account is optional; you can always order without one. We e-mail you a code, no password.')}</p>
        {q.e === 'google' ? <p role="alert">{tx('الدخول بجوجل ما كملش؛ جرّب تاني أو ادخل بالإيميل.', 'Google sign-in did not finish; try again or use your e-mail.')}</p> : null}
        <CustomerLogin locale={locale} google={!!googleConfig()} next={q.next === 'checkout' ? 'checkout' : 'account'} />
      </section>
    );
  }
  // newest first (customerOrders sorts by -createdAt); only what the card shows leaves the server
  const orders: AccountOrder[] = (await customerOrders(customer.id)).map((o) => ({
    id: String(o.id), code: o.code, at: o.createdAt, status: o.status, total: egp(o.totalEgp, locale), track: trackPath(locale, o.code),
  }));
  return (
    <section className="v2-section store-page account-page acct-page" data-testid="account-page">
      <AccountPanel
        locale={locale}
        title={TITLE[locale]}
        orders={orders}
        governorates={GOVERNORATES}
        profile={{ email: customer.email, name: customer.name ?? '', phone: customer.phone ?? '', governorate: customer.governorate ?? '', area: customer.area ?? '', address: customer.address ?? '' }}
      />
    </section>
  );
}
