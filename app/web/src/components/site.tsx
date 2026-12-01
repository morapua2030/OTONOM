import { CartLink } from '@/components/store.tsx';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { t, type Locale } from '@/lib/i18n.ts';
import { Bidi } from './bidi.tsx';
import { LangSwitch } from './LangSwitch.tsx';
import { ServiceNavMenu } from './ServiceNavMenu.tsx';
import { SiteNavLink } from './SiteNavLink.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { MobileMenu } from './MobileMenu.tsx';
import { StickyBarWatch } from './StickyBarWatch.tsx';
import { DeferredMetrics } from './DeferredMetrics.tsx';
import { bookVisitMessage, EXTERNAL_LINK, phoneDisplay, telHref, whatsappHref } from '@/lib/contact.ts';
import { SHOW_PROJECTS_LINKS } from '@/lib/nav-flags.ts';
import { DEFAULT_SITE_CONTENT, type SiteContent } from '@/lib/site-content.ts';
import { SITE_COPY } from '@/lib/site-copy.ts';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';

const label = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);

/** The desktop «الخدمات» dropdown (R9: the smart home has its own top item, so it is not repeated here). */
function serviceItems(locale: Locale) {
  const n = SITE_COPY[locale];
  return [
    { title: n.svc.iot.name, href: '/services/iot-embedded' },
    { title: n.svc.soft.name, href: '/services/software-engineering' },
    { title: n.svc.custom.name, href: '/services/custom-engineering' },
  ];
}

/** R9 (A3) desktop header: Smart home · Controllers · Packages · Services ▾ · Contact (the logo goes home). */
function DesktopLinks({ locale }: { locale: Locale }) {
  const n = SITE_COPY[locale].nav;
  const L = (p: string) => `/${locale}${p}`;
  return (
    <>
      <SiteNavLink href={L('/services/smart-home-automation')} label={n.smart} exact />
      <SiteNavLink href={L('/products')} label={n.ctrl} />
      <SiteNavLink href={L('/smart-home/packages')} label={n.pk} />
      <ServiceNavMenu locale={locale} label={n.svc} items={serviceItems(locale)} />
      {SHOW_PROJECTS_LINKS ? <SiteNavLink href={L('/projects')} label={n.work} /> : null}
      <SiteNavLink href={L('/contact')} label={n.contact} />
    </>
  );
}

function MenuGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="menu-group" role="group" aria-labelledby={`menu-group-${id}`} data-testid={`menu-group-${id}`}>
      <span className="menu-group-label" id={`menu-group-${id}`}>{title}</span>
      {children}
    </div>
  );
}

/**
 * R9 (A1–A4) mobile menu, one column: Smart home · Company · Help (small labels, not links), then «السلة» and
 * «احجز زيارة» as the one primary button. Cart, order tracking and the account follow the store switches.
 */
function MenuLinks({ locale, cart, account }: { locale: Locale; cart: boolean; account: boolean }) {
  const n = SITE_COPY[locale].nav;
  const L = (p: string) => `/${locale}${p}`;
  return (
    <>
      <MenuGroup id="smart" title={n.gSmart}>
        <SiteNavLink href={L('/services/smart-home-automation')} label={n.smart} exact />
        <SiteNavLink href={L('/products')} label={n.ctrl} />
        <SiteNavLink href={L('/smart-home/packages')} label={n.pk} />
        <SiteNavLink href={L('/try')} label={SIM_ENTRY[locale].cta} />
      </MenuGroup>
      <MenuGroup id="company" title={n.gCompany}>
        <SiteNavLink href={L('/services')} label={n.svc} exact />
        <SiteNavLink href={L('/about')} label={<Bidi text={n.aboutUs} locale={locale} />} />
        <SiteNavLink href={L('/business')} label={n.biz} />
        <SiteNavLink href={L('/start-project')} label={n.start} />
        {SHOW_PROJECTS_LINKS ? <SiteNavLink href={L('/projects')} label={n.work} /> : null}
      </MenuGroup>
      <MenuGroup id="help" title={n.gHelp}>
        <SiteNavLink href={L('/contact')} label={n.contact} />
        {cart ? <SiteNavLink href={L('/track')} label={n.track} /> : null}
        <SiteNavLink href={L('/support')} label={n.support} />
        {account ? <SiteNavLink href={L('/account')} label={n.account} /> : null}
      </MenuGroup>
      <div className="menu-end">
        {cart ? <SiteNavLink href={L('/cart')} label={n.cart} className="menu-cart" testId="menu-cart" /> : null}
        <Link className="btn drawer-book" href={L('/contact')} data-testid="menu-book">{n.book}</Link>
      </div>
    </>
  );
}

/** Header: the short "EN" / "عربي"; footer: the full language name, as in the design ("English" / "عربي"). */
function LanguageLink({ locale, place = 'header' }: { locale: Locale; place?: 'header' | 'footer' }) {
  const text = place === 'footer' ? label(locale, 'English', 'عربي') : label(locale, 'EN', 'عربي');
  return <LangSwitch locale={locale} label={text} name={label(locale, 'English', 'العربية')} className="lang-link" />;
}

export function SiteHeader({ locale, cart = false, account = false }: { locale: Locale; cart?: boolean; account?: boolean }) {
  const n = SITE_COPY[locale].nav;
  const navLabel = label(locale, 'القائمة الرئيسية', 'Main navigation');
  return (
    <header className="header">
      <div className="wrap header-row">
        <Link className="brand" href={`/${locale}`} aria-label={label(locale, 'OTONOM — الصفحة الرئيسية', 'OTONOM — home')}>
          <BrandLogo className="brand-logo brand-logo-header" variant="wordmark-light" decorative priority />
        </Link>
        <nav className="nav nav-desktop" aria-label={navLabel}><DesktopLinks locale={locale} /></nav>
        <div className="header-actions">
          <LanguageLink locale={locale} />
          {account ? <Link className="header-account" href={`/${locale}/account`} data-testid="header-account">{n.account}</Link> : null}
          {/* R9 (A2): the same cart link on every width (the mobile header used to hide it) */}
          {cart ? <span className="header-cart-slot" data-testid="mobile-cart"><CartLink locale={locale} /></span> : null}
          <Link className="btn btn-sm header-book" href={`/${locale}/contact`}>{n.book}</Link>
        </div>
        <MobileMenu className="menu-mobile" openLabel={n.menuOpen} closeLabel={n.menuClose} navLabel={navLabel}>
          <MenuLinks locale={locale} cart={cart} account={account} />
        </MobileMenu>
      </div>
      <StickyBarWatch />
    </header>
  );
}

const SOCIAL_LABELS: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', x: 'X' };

/** A footer column link: [text, path under /{locale}, optional data-testid]. */
type FooterLink = [text: string, href: string, testId?: string];
export type FooterColumn = { id: 'store' | 'company' | 'help'; title: string; links: FooterLink[] };

/**
 * R8 footer columns (owner, 2026-11-30): Store · Company · Help, 10 links when everything is visible (R9: «أعمالنا»
 * only behind SHOW_PROJECTS_LINKS). The links the footer no longer lists (smart home, the four services, businesses,
 * start a project, 16R/4R/6R) stay in the header menu and on the pages that lead to them.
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
    { id: 'company', title: c.foot.c3, links: [[c.nav.aboutUs, '/about'], ...(SHOW_PROJECTS_LINKS ? [[c.nav.work, '/projects'] as FooterLink] : []), [c.nav.svc, '/services'], [c.nav.contact, '/contact']] },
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
