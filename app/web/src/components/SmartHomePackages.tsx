import type { Locale } from '@/lib/i18n.ts';
import {
  CHANNEL_DEFINITION,
  formatPackageAmount,
  PACKAGE_FIT_NOTE,
  packageFit,
  packageFitLine,
  PACKAGE_COMMERCIAL_CAVEAT,
  packageComparisonRows,
  packageCurrency,
  packageText,
  SMART_HOME_PACKAGES,
  type SmartHomePackage,
  type SmartHomePackageItem,
} from '@/lib/smart-home-packages.ts';
import { Bidi, isolateText } from './bidi.tsx';
import { ItemVisual } from './package-items.tsx';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';
import { bookVisitHref, choosePackageLabel } from '@/lib/contact.ts';

const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);

/** Items whose quantity is shown everywhere (any package lists more than one unit): the 16R controller (×2/×2/×1). */
const QUANTITY_ITEMS = new Set(packageComparisonRows().filter((row) => row.showQuantities).map((row) => row.item));
const showsQuantity = (packageItem: SmartHomePackageItem) => QUANTITY_ITEMS.has(packageItem.key);

/** "Premium Package" / "باقة Premium" (design v2 reference). */
export const packageDisplayName = (entry: SmartHomePackage, locale: Locale) =>
  tx(locale, `باقة ${packageText(entry.name, locale)}`, `${packageText(entry.name, locale)} Package`);

export const packageItemLine = (packageItem: SmartHomePackageItem, locale: Locale) =>
  showsQuantity(packageItem) ? `${packageText(packageItem.name, locale)} × ${packageItem.quantity}` : packageText(packageItem.name, locale);

function ItemName({ packageItem, locale }: { packageItem: SmartHomePackageItem; locale: Locale }) {
  const line = packageItemLine(packageItem, locale);
  return packageItem.model ? (
    <a href={`/${locale}/products/${packageItem.model}`} data-product-model={packageItem.model}><Bidi text={line} locale={locale} /></a>
  ) : (
    <Bidi text={line} locale={locale} />
  );
}

function comparisonCell(quantity: number | null, showQuantities: boolean, locale: Locale) {
  if (quantity === null) return <span className="package-cell-none"><span aria-hidden="true">—</span><span className="sr-only">{tx(locale, 'غير مدرج في الباقة', 'Not in this package')}</span></span>;
  if (showQuantities) return <strong><bdi dir="ltr">×{quantity}</bdi></strong>;
  return <><span aria-hidden="true">✓</span><span className="sr-only">{tx(locale, 'مدرج', 'Included')}</span></>;
}

/** Item-by-package table built only from the registry (design v2 "Compare what's included"). */
export function PackageComparison({ locale, packages = SMART_HOME_PACKAGES }: { locale: Locale; packages?: readonly SmartHomePackage[] }) {
  const caption = tx(locale, 'قارن المكونات', 'Compare what’s included');
  return (
    <>
      <h3 className="package-compare-title">{caption}</h3>
      <p className="package-compare-hint" aria-hidden="true">{tx(locale, 'اسحب الجدول لعرض باقي الباقات', 'Swipe the table to see all packages')}</p>
      <div className="package-compare-scroll table-scroll" role="region" aria-label={caption} tabIndex={0} data-testid="package-comparison">
        <table className="data package-compare">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{tx(locale, 'المكوّن', 'Item')}</th>
              {packages.map((entry) => <th scope="col" key={entry.id}>{packageText(entry.name, locale)}</th>)}
            </tr>
          </thead>
          <tbody>
            {packageComparisonRows(packages).map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  <span className="package-compare-item">
                    <span className="package-compare-thumb" aria-hidden="true"><ItemVisual item={row.item} locale={locale} decorative sizes="44px" /></span>
                    {row.model ? (
                      <a href={`/${locale}/products/${row.model}`} data-product-model={row.model}><Bidi text={packageText(row.name, locale)} locale={locale} /></a>
                    ) : (
                      <Bidi text={packageText(row.name, locale)} locale={locale} />
                    )}
                  </span>
                </th>
                {packages.map((entry) => <td key={entry.id} data-package={entry.id}>{comparisonCell(row.cells[entry.id], row.showQuantities, locale)}</td>)}
              </tr>
            ))}
            <tr className="package-compare-price">
              <th scope="row">{tx(locale, 'السعر الإجمالي', 'Total price')}</th>
              {packages.map((entry) => <td key={entry.id} data-testid={`package-price-${entry.id}`}><bdi dir="ltr">{formatPackageAmount(entry.priceEgp)}</bdi> {packageCurrency(locale)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

/** R9 (D2): the channel definition, under the first «قناة» on a page. */
export function ChannelDefinition({ locale }: { locale: Locale }) {
  return <p className="pkg-channel-note" data-testid="channel-note"><Bidi text={packageText(CHANNEL_DEFINITION, locale)} locale={locale} /></p>;
}

/** R9 (D2): the muted line under the fit lines. */
export function PackageFitNote({ locale }: { locale: Locale }) {
  return <p className="pkg-fit-note" data-testid="package-fit-note">{packageText(PACKAGE_FIT_NOTE, locale)}</p>;
}

/** Index of the first package whose fit line counts channels (the channel definition goes under it). */
export const firstChannelFit = (packages: readonly SmartHomePackage[]) => packages.findIndex((entry) => packageFit(entry, packages)?.kind === 'channels');

/**
 * Packages page (design v2 "03 Packages"): the only place with the full package details (R9 C1). Each card lists its
 * items once (the duplicate photo grid is gone); the card id is the package slug, so «شوف التفاصيل» on Home and the
 * smart-home page lands on it (`#premium`); the old `#package-<slug>` anchors keep working. «اختار الباقة دي»
 * preselects the package on Contact.
 */
export function SmartHomePackages({ locale, comparison = false, packages = SMART_HOME_PACKAGES }: { locale: Locale; comparison?: boolean; packages?: readonly SmartHomePackage[] }) {
  const channelAt = firstChannelFit(packages);
  return (
    <>
      <div className="v2-pkg-list" data-testid="smart-home-packages">
        {packages.map((entry, index) => {
          const fit = packageFitLine(entry, locale, packages);
          return (
            <article className={`package-card v2-pkg-card v2-pkg-wide package-${entry.id}${entry.badge ? ' is-featured' : ''}`} id={entry.id} key={entry.id} data-testid="package-full" data-package={entry.id}>
              <span className="pkg-anchor" id={`package-${entry.id}`} aria-hidden="true" />
              <div className="v2-pkg-main">
                <div className="v2-pkg-top">
                  <span className="v2-pkg-num" dir="ltr">{String(index + 1).padStart(2, '0')}</span>
                  {entry.badge ? <span className="v2-pkg-badge">{packageText(entry.badge, locale)}</span> : null}
                </div>
                <h3><Bidi text={packageDisplayName(entry, locale)} locale={locale} /></h3>
                {fit ? <p className="pkg-fit" data-testid="package-fit"><Bidi text={fit} locale={locale} /></p> : null}
                {index === channelAt ? <ChannelDefinition locale={locale} /> : null}
                <ul className="v2-pkg-items pkg-items-list">
                  {entry.items.map((packageItem) => (
                    <li key={packageItem.key}>
                      <span className="pkg-item-thumb" aria-hidden="true"><ItemVisual item={packageItem.key} locale={locale} decorative sizes="40px" /></span>
                      <ItemName packageItem={packageItem} locale={locale} />
                    </li>
                  ))}
                </ul>
                <div className="v2-pkg-foot">
                  <div className="v2-pkg-price">
                    <span className="v2-pkg-price-label">{tx(locale, 'السعر الإجمالي', 'Total price')}</span>
                    <span className="v2-pkg-price-value"><bdi dir="ltr">{formatPackageAmount(entry.priceEgp)}</bdi> <span className="v2-pkg-currency">{packageCurrency(locale)}</span></span>
                  </div>
                  <a className="btn" href={bookVisitHref(locale, entry.id)} data-metric={`package_${entry.id}`} data-testid={`package-choose-${entry.id}`}>{choosePackageLabel(locale)}</a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <PackageFitNote locale={locale} />
      {comparison ? (
        <div className="sim-entry-banner" data-testid="sim-entry">
          <p><Bidi text={SIM_ENTRY[locale].banner} locale={locale} /></p>
          <a className="btn" href={`/${locale}/try`}>{SIM_ENTRY[locale].cta}</a>
        </div>
      ) : null}
      {comparison ? <section className="v2-section" aria-label={tx(locale, 'قارن المكونات', 'Compare what’s included')}><PackageComparison locale={locale} packages={packages} /><PackageCaveat locale={locale} /></section> : <PackageCaveat locale={locale} />}
    </>
  );
}

/** R9 (C1): the small card on Home and the smart-home page: name, price, fit line and «شوف التفاصيل» to the packages page. */
export function PackageMiniCard({ entry, locale, packages = SMART_HOME_PACKAGES }: { entry: SmartHomePackage; locale: Locale; packages?: readonly SmartHomePackage[] }) {
  const name = packageDisplayName(entry, locale);
  const fit = packageFitLine(entry, locale, packages);
  return (
    <article className={`pkg-mini${entry.badge ? ' is-featured' : ''}`} data-testid="package-mini" data-package={entry.id}>
      <div className="pkg-mini-head">
        <h3><Bidi text={name} locale={locale} /></h3>
        {entry.badge ? <span className="v2-pkg-badge">{packageText(entry.badge, locale)}</span> : null}
      </div>
      <p className="pkg-mini-price"><bdi dir="ltr">{formatPackageAmount(entry.priceEgp)}</bdi> <span className="v2-pkg-currency">{packageCurrency(locale)}</span></p>
      {fit ? <p className="pkg-fit" data-testid="package-fit"><Bidi text={fit} locale={locale} /></p> : null}
      <a className="v2-arrow-link pkg-mini-link" href={`/${locale}/smart-home/packages#${entry.id}`} data-testid={`package-details-${entry.id}`}>
        {tx(locale, 'شوف التفاصيل', 'See details')}<span className="sr-only">: {isolateText(name, locale)}</span><span className="v2-arrow-icon" aria-hidden="true">→</span>
      </a>
    </article>
  );
}

export function PackageCaveat({ locale }: { locale: Locale }) {
  return (
    <aside className="package-caveat" aria-label={tx(locale, 'تنبيه تجاري', 'Commercial notice')}>
      <strong>{tx(locale, 'قبل الاتفاق النهائي', 'Before any final agreement')}</strong>
      <p><Bidi text={packageText(PACKAGE_COMMERCIAL_CAVEAT, locale)} locale={locale} /></p>
    </aside>
  );
}
