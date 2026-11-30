import { CartLink } from '@/components/store.tsx';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { t, type Locale } from '@/lib/i18n.ts';
import { Bidi } from './bidi.tsx';
import { LangSwitch } from './LangSwitch.tsx';
import { ServiceNavMenu } from './ServiceNavMenu.tsx';
import { SiteNavLink } from './SiteNavLink.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { EscapableDetails } from './EscapableDetails.tsx';
import { DeferredMetrics } from './DeferredMetrics.tsx';
import { bookVisitMessage, EXTERNAL_LINK, phoneDisplay, telHref, whatsappHref } from '@/lib/contact.ts';
import { DEFAULT_SITE_CONTENT, type SiteContent } from '@/lib/site-content.ts';
import { SITE_COPY } from '@/lib/site-copy.ts';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';

const label = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);

/** Design v3.1 navigation (DR-099/106): Home · Smart Home · Controllers · Packages · Services ▾ · Our work · Contact. */
function serviceItems(locale: Locale) {
  const n = SITE_COPY[locale];
  return [
    { title: n.svc.iot.name, href: '/services/iot-embedded' },
    { title: n.svc.soft.name, href: '/services/software-engineering' },
    { title: n.svc.custom.name, href: '/services/custom-engineering' },
    { title: n.nav.smartAuto, href: '/services/smart-home-automation' },
  ];
}

function NavLinks({ locale, drawer = false }: { locale: Locale; drawer?: boolean }) {
  const n = SITE_COPY[locale].nav;
  const L = (p: string) => `/${locale}${p}`;
  return (
    <>
      <SiteNavLink href={L('')} label={n.home} exact />
      <SiteNavLink href={L('/services/smart-home-automation')} label={n.smart} exact />
      <SiteNavLink href={L('/products')} label={n.ctrl} />
      <SiteNavLink href={L('/smart-home/packages')} label={n.pk} />
      {drawer ? <SiteNavLink href={L('/try')} label={SIM_ENTRY[locale].cta} /> : null}
      <ServiceNavMenu locale={locale} label={n.svc} items={serviceItems(locale)} />
      <SiteNavLink href={L('/projects')} label={n.work} />
      <SiteNavLink href={L('/contact')} label={n.contact} />
      {drawer ? (
        <>
          <span className="drawer-rule" aria-hidden="true" />
          <SiteNavLink href={L('/about')} label={n.about} />
          <SiteNavLink href={L('/business/developers')} label={n.dev} />
          <SiteNavLink href={L('/business/contractors')} label={n.contr} />
          <SiteNavLink href={L('/start-project')} label={n.start} />
          <SiteNavLink href={L('/support')} label={n.support} />
        </>
      ) : null}
    </>
  );
}

function BookVisitLink({ locale, className }: { locale: Locale; className: string }) {
  return (
    <a className={className} href={whatsappHref(bookVisitMessage(locale))} {...EXTERNAL_LINK}>
      {label(locale, 'احجز زيارة', 'Book a visit')}
    </a>
  );
}

/** Header: the short "EN" / "عربي"; footer: the full language name, as in the design ("English" / "عربي"). */
function LanguageLink({ locale, place = 'header' }: { locale: Locale; place?: 'header' | 'footer' }) {
  const text = place === 'footer' ? label(locale, 'English', 'عربي') : label(locale, 'EN', 'عربي');
  return <LangSwitch locale={locale} label={text} name={label(locale, 'English', 'العربية')} className="lang-link" />;
}

export function SiteHeader({ locale, cart = false, account = false }: { locale: Locale; cart?: boolean; account?: boolean }) {
  const navLabel = label(locale, 'القائمة الرئيسية', 'Main navigation');
  return (
    <header className="header">
      <div className="wrap header-row">
        <Link className="brand" href={`/${locale}`} aria-label={label(locale, 'OTONOM — الصفحة الرئيسية', 'OTONOM — home')}>
          <BrandLogo className="brand-logo brand-logo-header" variant="wordmark-light" decorative priority />
        </Link>
        <nav className="nav nav-desktop" aria-label={navLabel}><NavLinks locale={locale} /></nav>
        <div className="header-actions">
          <LanguageLink locale={locale} />
          {account ? <Link className="header-account" href={`/${locale}/account`} data-testid="header-account">{label(locale, 'حسابي', 'My account')}</Link> : null}
          {cart ? <CartLink locale={locale} /> : null}
          <BookVisitLink locale={locale} className="btn btn-sm header-book" />
        </div>
        <EscapableDetails className="menu-mobile">
          <summary aria-label={navLabel}>
            <span className="hamburger" aria-hidden="true"><span /><span /><span /></span>
          </summary>
          <nav className="nav nav-mobile" aria-label={navLabel}>
            <NavLinks locale={locale} drawer />
            <BookVisitLink locale={locale} className="btn drawer-book" />
          </nav>
        </EscapableDetails>
      </div>
    </header>
  );
}

const SOCIAL_LABELS: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', x: 'X' };

/** A footer column link: [text, path under /{locale}, optional data-testid]. */
type FooterLink = [text: string, href: string, testId?: string];
export type FooterColumn = { id: 'store' | 'company' | 'help'; title: string; links: FooterLink[] };

/**
 * R8 footer columns (owner, 2026-11-30): Store · Company · Help, 11 links when everything is visible. The links the
 * footer no longer lists (smart home, the four services, developers, contractors, start a project, 16R/4R/6R) stay in
 * the header menu and on the pages that lead to them.
 */
export function footerColumns(locale: Locale, content: SiteContent): FooterColumn[] {
  const c = SITE_COPY[locale];
  const help: FooterLink[] = [];
  // R6: tracking and returns are shown only while the store is open
  if (content.store.visible) help.push([label(locale, 'تابع طلبك', 'Track your order'), '/track', 'footer-track'], [label(locale, 'الاسترجاع والضمان', 'Returns & warranty'), '/legal/returns', 'footer-returns']);
  // the privacy page only once the OWNER approved it in the admin
  if (content.privacy.approved) help.push([label(locale, 'الخصوصية', 'Privacy'), '/legal/privacy', 'footer-privacy']);
  help.push([c.nav.support, '/support']);
  return [
    { id: 'store', title: label(locale, 'المتجر', 'Store'), links: [[c.nav.ctrl, '/products'], [c.nav.pk, '/smart-home/packages'], [SIM_ENTRY[locale].cta, '/try']] },
    { id: 'company', title: c.foot.c3, links: [[label(locale, 'عن OTONOM', 'About OTONOM'), '/about'], [c.nav.work, '/projects'], [c.nav.svc, '/services'], [c.nav.contact, '/contact']] },
    { id: 'help', title: label(locale, 'المساعدة', 'Help'), links: help },
  ];
}

/** R8 footer (owner, 2026-11-30): logo + phone + WhatsApp, three link columns, then the copy line and the language. */
export function SiteFooter({ locale, content = DEFAULT_SITE_CONTENT }: { locale: Locale; publicRelease?: boolean; content?: SiteContent }) {
  const c = SITE_COPY[locale];
  const contact = content.contact;
  const L = (p: string) => `/${locale}${p}`;
  return (
    <footer className="footer">
      {/* one .wrap holds the three rows, so the hairlines between them run the content width */}
      <div className="wrap">
        <div className="footer-top" data-testid="footer-top">
          <Link className="brand" href={L('')} aria-label={label(locale, 'OTONOM — الصفحة الرئيسية', 'OTONOM — home')}>
            <BrandLogo className="brand-logo brand-logo-footer" variant="primary-dark" decorative />
          </Link>
          <div className="footer-actions">
            <a className="btn btn-on-dark footer-phone" href={telHref(contact.phoneE164)} data-testid="footer-phone"><bdi dir="ltr">{phoneDisplay(contact.phoneE164)}</bdi></a>
            <a className="btn footer-whatsapp" href={whatsappHref(bookVisitMessage(locale), contact.whatsappE164)} {...EXTERNAL_LINK} data-testid="footer-whatsapp">{c.foot.wa}</a>
          </div>
        </div>
        <div className="footer-cols">
          {footerColumns(locale, content).map((column) => (
            <nav aria-label={column.title} key={column.id} data-testid={`footer-col-${column.id}`}>
              <strong>{column.title}</strong>
              {column.links.map(([text, href, testId]) => <Link href={L(href)} key={href} data-testid={testId}><Bidi text={text} locale={locale} /></Link>)}
            </nav>
          ))}
        </div>
        <div className="footer-bottom" data-testid="footer-bottom">
          <p className="footer-copy"><bdi dir="ltr">© 2026 OTONOM</bdi> · <Bidi text={contact.address[locale]} locale={locale} /></p>
          <div className="footer-bottom-end">
            {/* Social links appear only when the admin fills them (none by default). */}
            {contact.socials.map((social) => (
              <a className="footer-social" href={social.url} {...EXTERNAL_LINK} key={social.network} data-testid={`footer-social-${social.network}`}>{SOCIAL_LABELS[social.network] ?? social.network}</a>
            ))}
            <LanguageLink locale={locale} place="footer" />
          </div>
        </div>
      </div>
      {/* Renders nothing. Loads the site metrics after the page load event (owner, 2026-11-04); imported here so it
          ships in the site chrome's existing script instead of adding a request before the first paint. */}
      <DeferredMetrics />
    </footer>
  );
}

export function Placeholder({ locale }: { locale: Locale }) {
  return <span className="placeholder">{t(locale).placeholderNote}</span>;
}

export function Section({ title, children, locale, intro, id }: { title: string; children: ReactNode; locale?: string; intro?: string; id?: string }) {
  return (
    <section className="section" id={id}>
      <h2><Bidi text={title} locale={locale ?? 'en'} /></h2>
      {intro && <p className="lead"><Bidi text={intro} locale={locale ?? 'en'} /></p>}
      {children}
    </section>
  );
}
