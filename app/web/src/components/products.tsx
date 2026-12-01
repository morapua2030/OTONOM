import { AddToCart } from '@/components/store.tsx';
import { egp } from '@/lib/store.ts';
import Image from 'next/image';
import type { ReactNode } from 'react';
import type { Locale } from '@/lib/i18n.ts';
import { CHANNEL_NOTE, PRODUCTS, controlChannels, localProductText, productsInPageOrder, type ProductModel, type PublicProduct } from '@/lib/products.ts';
import { channels } from '@/lib/count.ts';
import { bookVisitHref, bookVisitLabel } from '@/lib/contact.ts';
import { SIM_ENTRY } from '@/lib/simulator/copy.ts';
import { Bidi } from './bidi.tsx';
import { TrustLine } from './trust-line.tsx';

const tx = (locale: Locale, ar: string, en: string) => (locale === 'ar' ? ar : en);
const productHref = (locale: Locale, product: PublicProduct) => `/${locale}/products/${product.model}`;
const rfqHref = (locale: Locale, product: PublicProduct) =>
  `/${locale}/start-project?service=smart-home`;

export function ProductGrid({ locale, limit, eager = false }: { locale: Locale; limit?: number; eager?: boolean }) {
  const products = typeof limit === 'number' ? PRODUCTS.slice(0, limit) : PRODUCTS;
  return (
    <ul className="product-grid">
      {products.map((product, index) => (
        <li className="product-card" key={product.model}>
          <a className="product-card-image" href={productHref(locale, product)} aria-label={product.name}>
            {/* R9 (H): the card's own name and kicker caption the photo, so the photo is decorative here */}
            <Image
              src={product.image}
              alt=""
              width={1254}
              height={1254}
              sizes="(max-width: 760px) 92vw, (max-width: 1100px) 45vw, 380px"
              priority={eager || index === 0}
            />
          </a>
          <div className="product-card-copy">
            <span className="model-kicker"><bdi dir="ltr">{product.model.toUpperCase()}</bdi> · <Bidi text={channels(product.channels, locale)} locale={locale} /></span>
            <h3>{product.name}</h3>
            <p><Bidi text={localProductText(product.summary, locale)} locale={locale} /></p>
            <div className="actions">
              <a className="btn" href={productHref(locale, product)}>{tx(locale, 'شوف التفاصيل', 'See details')}</a>
              <a className="text-link" href={rfqHref(locale, product)}>{tx(locale, 'اسأل عن الملاءمة', 'Ask about fit')}</a>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Design v2 "02 Controllers" note per model (DR-102 facts only); R9 (D3): Egyptian Arabic, like the product pages. */
const CONTROLLER_NOTES: Record<string, [string, string]> = {
  '4r': ['اسأل فريقنا لو 4R مناسب لبيتك.', 'Ask our team whether the 4R fits your home.'],
  '6r': ['اسأل فريقنا لو 6R مناسب لبيتك.', 'Ask our team whether the 6R fits your home.'],
  '16r': ['موجود في كل الباقات: اتنين في Premium و Plus، وواحد في Essential.', 'In every package: two in Premium and Plus, one in Essential.'],
};

/** R9 (D2): the channel count as a pill, and (once per page, under the first «قناة») what one channel is. */
export function ChannelFact({ locale, channels: n, explain = false }: { locale: Locale; channels: number; explain?: boolean }) {
  return (
    <>
      <span className="v2-pill"><Bidi text={controlChannels(n, locale)} locale={locale} /></span>
      {explain ? <span className="channel-note" data-testid="channel-note"><Bidi text={localProductText(CHANNEL_NOTE, locale)} locale={locale} /></span> : null}
    </>
  );
}

type StoreOffer = { priceEgp: number | null; available: boolean } | null | undefined;

/**
 * R9 (B1, E1): the buttons of a controller page. One primary button: «ضيف للسلة» while the store sells the board;
 * otherwise (store hidden, no price, or not available) «احجز زيارة» becomes the primary one. «احجز زيارة» always goes
 * to /contact. The promise line sits next to the price; the try / packages choices are text links under the buttons.
 */
export function ProductActions({ locale, model, store }: { locale: Locale; model: ProductModel; store?: StoreOffer }) {
  const canBuy = !!store && store.available && !!store.priceEgp;
  return (
    <div className="product-actions" data-testid="product-actions">
      {/* R5 store: price and order button, only while the store is open */}
      {store ? (
        <div className="v2-actions store-buy" data-testid="product-store">
          {store.priceEgp ? <span className="store-price" data-testid="product-price">{egp(store.priceEgp, locale)}</span> : null}
          <AddToCart locale={locale} model={model} available={canBuy} />
        </div>
      ) : null}
      {store?.priceEgp ? <TrustLine locale={locale} variant="controller" /> : null}
      <div className="v2-actions">
        <a className={canBuy ? 'btn secondary' : 'btn'} href={bookVisitHref(locale)} data-testid="product-book-visit">{bookVisitLabel(locale)}</a>
      </div>
      <p className="product-links" data-testid="product-links">
        {model === '16r' ? (
          <>
            <a className="text-link" href={`/${locale}/try`} data-testid="sim-entry">{`${tx(locale, 'مش متأكد؟', 'Not sure?')} ${SIM_ENTRY[locale].cta}`}</a>
            <span className="product-links-sep" aria-hidden="true">·</span>
          </>
        ) : null}
        <a className="text-link" href={`/${locale}/smart-home/packages`} data-testid="product-packages-link">{tx(locale, 'شوف الباقات', 'See the packages')}</a>
      </p>
    </div>
  );
}

/** One row card per controller (design v2 "02 Controllers"); facts come from the product registry only. */
export function ControllerRows({ locale, store }: { locale: Locale; store?: Record<string, { priceEgp: number | null; available: boolean }> | null }) {
  return (
    <ul className="v2-ctrl-list">
      {productsInPageOrder().map((product, index) => {
        const name = product.model.toUpperCase();
        const note = CONTROLLER_NOTES[product.model];
        return (
          <li className="v2-ctrl-row" key={product.model} data-model={product.model}>
            <a className="v2-img-panel" href={productHref(locale, product)} aria-label={product.name}>
              <Image src={product.image} alt={localProductText(product.alt, locale)} width={1254} height={1254} sizes="(max-width: 760px) 80vw, 420px" priority={index === 0} />
            </a>
            <div className="v2-ctrl-info">
              <h3 className="v2-ctrl-name" dir="ltr">{name}</h3>
              <span className="v2-ctrl-label">{tx(locale, 'كنترولر ذكي', 'Smart controller')}</span>
              <ChannelFact locale={locale} channels={product.channels} explain={index === 0} />
              {note ? <p><Bidi text={tx(locale, note[0], note[1])} locale={locale} /></p> : null}
              {store?.[product.model] ? (
                <div className="v2-actions store-buy" data-testid={`list-store-${product.model}`}>
                  {store[product.model].priceEgp ? <span className="store-price">{egp(store[product.model].priceEgp as number, locale)}</span> : null}
                  <AddToCart locale={locale} model={product.model} available={store[product.model].available && !!store[product.model].priceEgp} />
                </div>
              ) : null}
              <div className="v2-actions">
                {/* R9 (B1): one primary button per card: «ضيف للسلة» while the board is sold, else this one */}
                <a className={store?.[product.model]?.available && store[product.model].priceEgp ? 'btn secondary' : 'btn'} href={`/${locale}/contact`}><Bidi text={tx(locale, `اسأل عن ${name}`, `Ask about ${name}`)} locale={locale} /></a>
                {product.model === '16r' ? <a className="btn secondary" href={`/${locale}/smart-home/packages`}>{tx(locale, 'عرض الباقات', 'See packages')}</a> : null}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type ComparisonRow = { key: string; label: (locale: Locale) => string; value: (product: PublicProduct, locale: Locale) => ReactNode };

/** One row definition feeds both the desktop table and the stacked mobile cards, so the views cannot drift. */
const COMPARISON_ROWS: readonly ComparisonRow[] = [
  { key: 'channels', label: (locale) => tx(locale, 'قنوات التحكم', 'Control channels'), value: (product) => <strong><bdi dir="ltr">{product.channels}</bdi></strong> },
  // R9 (D1): the electrical-specs and price/warranty status rows were notes for the team, not customer facts; removed.
  { key: 'next-step', label: (locale) => tx(locale, 'الإجراء', 'Next step'), value: (product, locale) => <a href={rfqHref(locale, product)}>{tx(locale, 'راجع الملاءمة', 'Review fit')}</a> },
];

/** `captioned`: the stacked card shows the name next to the photo, so there the photo is decorative (alt=""). */
const comparisonImage = (product: PublicProduct, locale: Locale, captioned = false) => (
  <Image src={product.image} alt={captioned ? '' : localProductText(product.alt, locale)} width={180} height={180} sizes="180px" />
);

export function ProductComparison({ locale }: { locale: Locale }) {
  const caption = tx(locale, 'مقارنة تعتمد على الحقائق المؤكدة فقط', 'Comparison using confirmed facts only');
  return (
    <>
      <div className="table-scroll product-compare-wrap">
        <table className="data product-compare">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{tx(locale, 'الموديل', 'Model')}</th>
              {PRODUCTS.map((product) => <th scope="col" key={product.model}><bdi dir="ltr">{product.model.toUpperCase()}</bdi></th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{tx(locale, 'الصورة الفعلية', 'Genuine image')}</th>
              {PRODUCTS.map((product) => <td key={product.model}>{comparisonImage(product, locale)}</td>)}
            </tr>
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.key}>
                <th scope="row">{row.label(locale)}</th>
                {PRODUCTS.map((product) => <td key={product.model}>{row.value(product, locale)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="product-compare-stack" data-testid="product-compare-stack">
        <p className="product-compare-stack-caption">{caption}</p>
        {PRODUCTS.map((product) => (
          <article className="product-compare-card" key={product.model} aria-labelledby={`compare-card-${product.model}`}>
            <div className="product-compare-card-head">
              {comparisonImage(product, locale, true)}
              <div>
                <p className="model-kicker"><bdi dir="ltr">{product.model.toUpperCase()}</bdi></p>
                <h2 id={`compare-card-${product.model}`}>{product.name}</h2>
              </div>
            </div>
            <dl>
              {COMPARISON_ROWS.map((row) => (
                <div key={row.key}>
                  <dt>{row.label(locale)}</dt>
                  <dd>{row.value(product, locale)}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
      </div>
    </>
  );
}
