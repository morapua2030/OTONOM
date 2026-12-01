import Image from 'next/image';
import type { Locale } from '@/lib/i18n.ts';
import { localProductText, requireProductByModel } from '@/lib/products.ts';
import { packageText, SMART_HOME_PACKAGES, type PackageItemKey, type SmartHomePackage } from '@/lib/smart-home-packages.ts';
import { bookVisitHref } from '@/lib/contact.ts';
import { channels } from '@/lib/count.ts';
import { Bidi } from './bidi.tsx';
import { SwashText } from './v2.tsx';
import { ItemVisual } from './package-items.tsx';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';
import { ChannelDefinition, PackageFitNote, PackageMiniCard } from './SmartHomePackages.tsx';
import { TrustLine } from './trust-line.tsx';
import { HomeTryDemo } from './home-try-demo.tsx';
import { SimIcon } from './simulator/icons.tsx';
import { HERO_BAR, HERO_HINT, heroDemo, type HeroRoutines } from '@/lib/simulator/hero.ts';

const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);

/** Home (mix) copy, verbatim from the owner-approved design v2 reference (DR-100; AR colloquial, EN). */
export const HOME_MIX = {
  eyebrow: 'OTONOM · IoT Solutions',
  title: { ar: 'بيتك ومشروعك، شغّالين بذكاء.', en: 'Your home and your project, running smart.' },
  swash: { ar: 'بذكاء.', en: 'smart.' },
  lead: {
    ar: 'OTONOM شركة هندسية مصرية بتصمّم وتركّب المنزل الذكي بكنترولر OTONOM 16R، وبتطوّر حلول إنترنت الأشياء والبرمجيات للأفراد والشركات.',
    en: 'OTONOM is an Egyptian engineering company. We design and install smart homes built on the OTONOM 16R controller, and we build IoT and software solutions for people and businesses.',
  },
};

const ITEM_ORDER: PackageItemKey[] = ['controller', 'alexa', 'lock', 'ir', 'gas', 'panel'];
const ENTRY_CHIPS = [['عندي فكرة', 'I have an idea'], ['عندي نموذج أولي', 'I have a prototype'], ['عندي نظام قائم', 'I have an existing system'], ['لسه مش متأكد', 'Not sure yet']] as const;
const STEPS = [
  ['احجز زيارة', 'ابعتلنا على واتساب والباقة اللي مهتم بيها.', 'Book a visit', 'Message us on WhatsApp with the package you’re interested in.'],
  ['اختار الباقة', 'Premium أو Plus أو Essential حسب احتياج بيتك.', 'Pick your package', 'Premium, Plus or Essential, based on what your home needs.'],
  ['فريقنا بيركّب', 'فريقنا بيركّب الكنترولر ولوحة الكهرباء والأسلاك.', 'We install', 'Our team fits the controller, panel and wiring.'],
  ['تحكّم بصوتك أو بريموت IR', 'شغّل بيتك بصوتك مع Amazon Alexa أو بريموت IR.', 'Control it by voice or IR remote', 'Run your home by voice with Amazon Alexa or with the IR remote.'],
] as const;

/** "Everything in a package" grid (shared by Home and the smart-home page). */
export function HomeItemsSection({ locale, packages = SMART_HOME_PACKAGES }: { locale: Locale; packages?: readonly SmartHomePackage[] }) {
  const itemNames = new Map(packages.flatMap((entry) => entry.items).map((entry) => [entry.key, entry.name]));
  return (
      <section className="v2-section" aria-labelledby="home-items">
      <div className="v2-section-head">
        <h2 id="home-items"><SwashText text={tx(locale, 'كل اللي في الباقة', 'Everything in a package')} word={tx(locale, 'الباقة', 'package')} locale={locale} /></h2>
        <p><Bidi text={tx(locale, 'المكوّنات اللي بتتكوّن منها باقات OTONOM للمنزل الذكي.', 'The parts that go into OTONOM Smart Home Packages.')} locale={locale} /></p>
      </div>
      <ul className="v2-items-grid">
        {ITEM_ORDER.map((key) => (
          <li className="v2-item-card" key={key}>
            <span className="v2-item-visual"><ItemVisual item={key} locale={locale} decorative sizes="(max-width: 600px) 28vw, 160px" /></span>
            <span className="v2-item-label"><Bidi text={packageText(itemNames.get(key)!, locale)} locale={locale} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * R9 (C1): three small package cards (name, price, fit line, «شوف التفاصيل» to `/smart-home/packages#<slug>`), shared by
 * Home and the smart-home page. The full details (items, «اختار الباقة دي») live on the packages page only.
 */
export function HomePackagesSection({ locale, packages = SMART_HOME_PACKAGES, trust = false, channelNote = false }: { locale: Locale; packages?: readonly SmartHomePackage[]; trust?: boolean; channelNote?: boolean }) {
  return (
      <section className="v2-section pkg-mini-section" aria-labelledby="home-packages">
      <div className="v2-section-head">
        <h2 id="home-packages">{tx(locale, 'باقات المنزل الذكي', 'Smart Home Packages')}</h2>
        <p><Bidi text={tx(locale, '3 باقات، وكل باقة بسعرها.', '3 packages, each with its price.')} locale={locale} /></p>
      </div>
      <div className="pkg-mini-grid" data-testid="home-packages">
        {packages.map((entry) => <PackageMiniCard entry={entry} locale={locale} packages={packages} key={entry.id} />)}
      </div>
      <div className="pkg-mini-notes">
        <PackageFitNote locale={locale} />
        {channelNote ? <ChannelDefinition locale={locale} /> : null}
        {trust ? <TrustLine locale={locale} variant="packages" /> : null}
      </div>
    </section>
  );
}

export function HomeMix({ locale, packages = SMART_HOME_PACKAGES, routines }: { locale: Locale; packages?: readonly SmartHomePackage[]; routines?: HeroRoutines }) {
  const L = (p: string) => `/${locale}${p}`;
  const r16 = requireProductByModel('16r');
  const minis = (['4r', '6r'] as const).map((model) => requireProductByModel(model));
  return (
    <div className="v2-home">
      <section className="v2-hero home-hero" aria-labelledby="home-title">
        <div className="v2-hero-copy">
          <span className="v2-eyebrow" dir="ltr">{HOME_MIX.eyebrow}</span>
          <h1 id="home-title"><SwashText text={HOME_MIX.title[locale]} word={HOME_MIX.swash[locale]} locale={locale} /></h1>
          <p className="v2-lead"><Bidi text={HOME_MIX.lead[locale]} locale={locale} /></p>
          {/* R7 (owner 2026-11-29): «جرّب بيتك الذكي» is the primary. R9 (B1): the same buttons on phones too. */}
          <div className="v2-actions home-try-actions">
            <a className="btn home-try-cta" href={L('/try')} data-testid="sim-entry"><SimIcon name="play" stroke="currentColor" fill="currentColor" size={16} />{SIM_ENTRY[locale].cta}</a>
            <a className="btn secondary" href={L('/smart-home/packages')}>{tx(locale, 'عرض الباقات', 'See packages')}</a>
            <a className="home-try-link" href="#start">{tx(locale, 'ابدأ مشروعك', 'Start your project')}</a>
          </div>
          <p className="home-try-hint">{HERO_HINT[locale]}</p>
          <TrustLine locale={locale} variant="short" className="home-hero-trust" />
        </div>
        <div className="v2-hero-card">
          <Image src={r16.image} alt={localProductText(r16.alt, locale)} width={1254} height={1254} sizes="(max-width: 900px) 70vw, 420px" preload fetchPriority="high" />
          <span className="v2-pill v2-badge-pin"><Bidi text={tx(locale, 'كنترولر 16R الذكي', '16R Smart Controller')} locale={locale} /></span>
        </div>
        <HomeTryDemo locale={locale} data={heroDemo(locale, routines)} />
      </section>

      <section className="v2-section" aria-labelledby="home-16r">
        <h2 id="home-16r"><bdi dir="ltr">16R</bdi> — <SwashText text={tx(locale, 'قلب المنظومة', 'the heart of the system')} word={tx(locale, 'قلب', 'heart')} locale={locale} /></h2>
        <div className="v2-spotlight">
          <div className="v2-img-panel">
            <Image src={r16.image} alt={localProductText(r16.alt, locale)} width={1254} height={1254} sizes="(max-width: 900px) 80vw, 420px" />
          </div>
          <div className="v2-spotlight-info">
            <span className="v2-model-huge" dir="ltr">16R</span>
            <span className="v2-pill"><Bidi text={tx(locale, `${channels(16, locale)} تحكم`, '16 control channels')} locale={locale} /></span>
            <p><Bidi text={tx(locale, 'الكنترولر اللي جوه كل باقات OTONOM', 'The controller inside every OTONOM package')} locale={locale} /></p>
            <a className="btn" href={L('/products/16r')} data-testid="home-16r-details">{tx(locale, 'شوف التفاصيل', 'See details')}<span className="sr-only">: <bdi dir="ltr">16R</bdi></span></a>
          </div>
        </div>
        <div className="v2-mini-grid">
          {minis.map((product) => (
            <a className="v2-mini-card" href={L(`/products/${product.model}`)} key={product.model}>
              <span className="v2-mini-img"><Image src={product.image} alt={localProductText(product.alt, locale)} width={1254} height={1254} sizes="88px" /></span>
              <span className="v2-mini-copy">
                <span className="v2-mini-name" dir="ltr">{product.model.toUpperCase()}</span>
                <span className="v2-mini-ch"><Bidi text={tx(locale, `${channels(product.channels, locale)} تحكم`, `${product.channels} control channels`)} locale={locale} /></span>
              </span>
              <span className="v2-mini-arrow" aria-hidden="true">→</span>
            </a>
          ))}
        </div>
      </section>

      <HomePackagesSection locale={locale} packages={packages} trust />

      <section className="v2-section" id="start" aria-labelledby="home-start">
        <div className="v2-section-head">
          <h2 id="home-start"><SwashText text={tx(locale, 'أكتر من منزل ذكي', 'More than smart home')} word={tx(locale, 'منزل ذكي', 'smart home')} locale={locale} /></h2>
          <p><Bidi text={tx(locale, 'OTONOM بتشتغل في أربع تخصصات هندسية.', 'OTONOM works across four engineering disciplines.')} locale={locale} /></p>
        </div>
        <a className="v2-arrow-link" href={L('/services')} data-testid="see-services">{tx(locale, 'شوف خدماتنا', 'See our services')}<span className="v2-arrow-icon" aria-hidden="true">→</span></a>
        <div className="v2-entry">
          <span className="v2-entry-label">{tx(locale, 'ابدأ مشروعك', 'Start your project')}</span>
          {ENTRY_CHIPS.map(([ar, en]) => <a className="v2-chip" href={L('/start-project')} key={en}>{tx(locale, ar, en)}</a>)}
        </div>
      </section>

      {/* R9 (C1, length): the steps are in full on the smart home page; home keeps their titles and a link there */}
      <section className="v2-section home-steps-mini" aria-labelledby="home-steps">
        <h2 id="home-steps">{tx(locale, 'إزاي بنشتغل', 'How it works')}</h2>
        <ol className="home-steps-mini-list">
          {STEPS.map(([arTitle, , enTitle], index) => (
            <li key={enTitle}>
              <span className="v2-step-num" dir="ltr">{index + 1}</span>
              <span><Bidi text={tx(locale, arTitle, enTitle)} locale={locale} /></span>
            </li>
          ))}
        </ol>
        <a className="v2-arrow-link" href={L('/services/smart-home-automation#smart-steps')} data-testid="home-steps-more">{tx(locale, 'شوف التفاصيل', 'See details')}<span className="v2-arrow-icon" aria-hidden="true">→</span></a>
      </section>

      <section className="v2-section" aria-labelledby="home-alexa">
        <div className="v2-band-dark">
          <h2 id="home-alexa"><Bidi text={tx(locale, 'كل الباقات فيها Amazon Alexa، وتقدر تتحكم في الإضاءة والتكييف والأجهزة بصوتك.', 'Every package includes Amazon Alexa, so you can control lights, AC and devices by voice.')} locale={locale} /></h2>
          <div className="v2-band-side">
            <span className="v2-band-visual"><ItemVisual item="alexa" locale={locale} sizes="200px" /></span>
            <div className="v2-band-actions">
              <a className="btn btn-on-dark is-primary" href={bookVisitHref(locale)}>{tx(locale, 'احجز زيارة', 'Book a visit')}</a>
              <a className="btn btn-on-dark" href={L('/smart-home/packages')}>{tx(locale, 'قارن الباقات', 'Compare packages')}</a>
            </div>
          </div>
        </div>
      </section>

      <section className="v2-section" aria-labelledby="home-business">
        <div className="v2-band-ice">
          <div className="v2-section-head">
            <h2 id="home-business">{tx(locale, 'للشركات والمطوّرين', 'For businesses and developers')}</h2>
            <p>{tx(locale, 'مشروعات متعددة الوحدات بنراجعها هندسيًا معاك.', 'Multi-unit projects reviewed with you, engineer to engineer.')}</p>
          </div>
          <div className="v2-actions">
            <a className="btn secondary" href={L('/business#developers')}>{tx(locale, 'للمطوّرين', 'Developers')}</a>
            <a className="btn secondary" href={L('/business#contractors')}>{tx(locale, 'للمقاولين', 'Contractors')}</a>
          </div>
        </div>
      </section>

      {/* R7 (owner 2026-11-29): below 1024 px, a sticky bar to /try (home page only). */}
      <a className="home-try-bar" href={L('/try')} data-testid="home-try-bar">
        <span className="home-try-bar-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M3 11l9-7 9 7" /><path d="M5 9.5V20h14V9.5" /><path d="M10 20v-6h4v6" /></svg>
        </span>
        <span className="home-try-bar-text">
          <span className="home-try-bar-title">{HERO_BAR[locale].title}</span>
          <span className="home-try-bar-line">{HERO_BAR[locale].line}</span>
        </span>
        <span className="home-try-bar-go" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M9 6l6 6-6 6" /></svg>
        </span>
      </a>
    </div>
  );
}
