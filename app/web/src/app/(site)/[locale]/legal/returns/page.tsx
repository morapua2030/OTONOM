import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { isLocale, type Locale } from '@/lib/i18n.ts';
import { pageMetadata } from '@/lib/seo.ts';
import { loadSiteContent } from '@/lib/site-content.ts';
import { privacyBlocks } from '@/lib/privacy-draft.ts';
import { Bidi } from '@/components/bidi.tsx';
import { phoneDisplay } from '@/lib/contact.ts';

export const dynamic = 'force-dynamic';
type P = { params: Promise<{ locale: string }> };
const TITLE = { ar: 'الاسترجاع والضمان', en: 'Returns & warranty' } as const;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata({ locale, path: '/legal/returns', title: TITLE[locale], description: locale === 'ar' ? 'شروط الاسترجاع والاستبدال والضمان لطلبات المتجر.' : 'Return, exchange and warranty terms for store orders.' });
}

/** R5 returns & warranty text from the admin: shown only when the store is open and the OWNER approved the text (404 otherwise). */
export default async function ReturnsPage({ params }: P) {
  const { locale: value } = await params;
  if (!isLocale(value)) notFound();
  const locale = value as Locale;
  const content = await loadSiteContent();
  if (!content.store.visible || !content.returns?.approved) notFound();
  const contact = [phoneDisplay(content.contact.phoneE164), content.contact.email].filter(Boolean).join(' · ');
  const text = content.returns.body[locale].replaceAll('{contact}', contact);
  return (
    <article className="privacy-page v2-section" data-testid="returns-page">
      <h1>{TITLE[locale]}</h1>
      {privacyBlocks(text).map((block, i) => (block.kind === 'h2' ? <h2 key={i}><Bidi text={block.text} locale={locale} /></h2> : <p key={i}><Bidi text={block.text} locale={locale} /></p>))}
    </article>
  );
}
