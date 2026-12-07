import type { Locale } from './i18n.ts';
import type { ProductModel } from './products.ts';
import { channels, rooms } from './count.ts';

export const SMART_HOME_PACKAGE_IDS = ['premium', 'plus', 'essential'] as const;
export type SmartHomePackageId = (typeof SMART_HOME_PACKAGE_IDS)[number];

type LocalText = { ar: string; en: string };
export type SmartHomePackage = {
  id: SmartHomePackageId;
  name: LocalText;
  priceEgp: number;
  badge?: LocalText;
  items: Array<SmartHomePackageItem>;
};
/** Stable item keys; the design v2 tiles and table thumbnails are chosen from this key. */
export const PACKAGE_ITEM_KEYS = ['alexa', 'lock', 'ir', 'gas', 'controller', 'panel'] as const;
export type PackageItemKey = (typeof PACKAGE_ITEM_KEYS)[number];
/** `model` links an item to its public OTONOM product page (DR-094: the brochure's R16 is the OTONOM 16R). */
export type SmartHomePackageItem = { key: PackageItemKey; name: LocalText; quantity: number; model?: ProductModel };

const item = (key: PackageItemKey, en: string, ar: string, quantity = 1, model?: ProductModel): SmartHomePackageItem =>
  model ? { key, name: { en, ar }, quantity, model } : { key, name: { en, ar }, quantity };

/** Display names from the design v2 reference; "16R Smart Controller" everywhere (DR-103). */
const ALEXA = (): SmartHomePackageItem => item('alexa', 'Amazon Alexa', 'Amazon Alexa');
const LOCK = (): SmartHomePackageItem => item('lock', 'Smart Lock', 'قفل ذكي');
const IR = (): SmartHomePackageItem => item('ir', 'IR Remote', 'ريموت IR');
const GAS = (): SmartHomePackageItem => item('gas', 'Gas Sensor', 'حساس غاز');
const CONTROLLER = (quantity: number): SmartHomePackageItem => item('controller', '16R Smart Controller', 'كنترولر 16R الذكي', quantity, '16r');
const PANEL = (): SmartHomePackageItem => item('panel', 'Electrical Panel & Wires', 'لوحة كهرباء وأسلاك');

/**
 * Owner-approved D5 package source of truth, transcribed from packages PDF.pdf.
 * Prices are display-only and never constitute a checkout or a final quotation.
 * R10 (management 2026-12-07): the built-in prices are the customer (B2C) sheet totals, Σ (unit + installation) × qty;
 * the site shows the published catalog-packages prices and uses these only when the database is unreachable.
 */
export const SMART_HOME_PACKAGES: readonly SmartHomePackage[] = [
  {
    id: 'premium',
    name: { en: 'Premium', ar: 'Premium' },
    priceEgp: 46_900,
    badge: { en: 'Most complete', ar: 'الأكثر تكاملاً' },
    items: [ALEXA(), LOCK(), IR(), GAS(), CONTROLLER(2), PANEL()],
  },
  {
    id: 'plus',
    name: { en: 'Plus', ar: 'Plus' },
    priceEgp: 34_400,
    items: [ALEXA(), IR(), GAS(), CONTROLLER(2), PANEL()],
  },
  {
    id: 'essential',
    name: { en: 'Essential', ar: 'Essential' },
    priceEgp: 25_400,
    items: [ALEXA(), IR(), GAS(), CONTROLLER(1), PANEL()],
  },
] as const;

/** Updated per DR-102: installation by OTONOM is included; scope, site conditions and extra wiring are confirmed first. */
export const PACKAGE_COMMERCIAL_CAVEAT: LocalText = {
  en: 'Installation by OTONOM is included in the package price. The final scope, site conditions and any extra wiring are confirmed with OTONOM before any agreement.',
  ar: 'التركيب بإيد فريق OTONOM داخل في سعر الباقة. قبل الاتفاق، بنأكد معاك النطاق النهائي وظروف المكان وأي أسلاك زيادة.',
};

export function isSmartHomePackageId(value: unknown): value is SmartHomePackageId {
  return typeof value === 'string' && (SMART_HOME_PACKAGE_IDS as readonly string[]).includes(value.toLowerCase());
}

export function smartHomePackage(value: unknown): SmartHomePackage | null {
  if (!isSmartHomePackageId(value)) return null;
  return SMART_HOME_PACKAGES.find((entry) => entry.id === value.toLowerCase()) ?? null;
}

export type PackageComparisonRow = {
  key: string;
  item: PackageItemKey;
  name: LocalText;
  model?: ProductModel;
  /** Listed quantity per package, or `null` when the brochure does not list the item for that package. */
  cells: Record<SmartHomePackageId, number | null>;
  /** True when any package lists more than one unit, so every listed cell in the row shows its quantity. */
  showQuantities: boolean;
};

/**
 * Item-by-package matrix derived from the registry: rows follow first appearance in data order,
 * keyed by the stable English item name. Nothing is hard-coded here.
 */
export function packageComparisonRows(packages: readonly SmartHomePackage[] = SMART_HOME_PACKAGES): PackageComparisonRow[] {
  const rows = new Map<string, PackageComparisonRow>();
  for (const entry of packages) {
    for (const packageItem of entry.items) {
      let row = rows.get(packageItem.name.en);
      if (!row) {
        const cells = Object.fromEntries(packages.map((other) => [other.id, null])) as Record<SmartHomePackageId, number | null>;
        row = { key: packageItem.name.en, item: packageItem.key, name: { ...packageItem.name }, ...(packageItem.model ? { model: packageItem.model } : {}), cells, showQuantities: false };
        rows.set(row.key, row);
      }
      row.cells[entry.id] = packageItem.quantity;
      if (packageItem.quantity > 1) row.showQuantities = true;
    }
  }
  return [...rows.values()];
}

export function packageText(value: LocalText, locale: Locale): string {
  return value[locale];
}

export function formatPackagePrice(priceEgp: number, locale: Locale): string {
  // Latin digits in both locales, as in the design v2 price cards ("44,000"); see lib/format.ts NUMBERING.
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-EG', {
    style: 'currency',
    currency: 'EGP',
    numberingSystem: 'latn',
    maximumFractionDigits: 0,
  }).format(priceEgp);
}

/** Amount with Latin digits and grouping, as in the design v2 price cards ("44,000"); currency shown separately. */
export function formatPackageAmount(priceEgp: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(priceEgp);
}

export const packageCurrency = (locale: Locale) => (locale === 'ar' ? 'ج.م' : 'EGP');

// ---- R9 (D2): who each package fits, computed from its controllers --------------------------------------------------
/** Channels on one 16R controller (the board's own count; the simulator reads the same figure). */
export const CHANNELS_PER_16R = 16;

/** Channels a package covers: the number of 16R controllers in it × 16. Stays right when the owner edits a package. */
export function packageChannels(entry: SmartHomePackage): number {
  return entry.items.filter((item) => item.model === '16r' || item.key === 'controller').reduce((total, item) => total + item.quantity, 0) * CHANNELS_PER_16R;
}

/** How an added item is named in a fit line ("+ a smart lock"); any other item falls back to its own name. */
const FIT_EXTRA: Partial<Record<PackageItemKey, LocalText>> = {
  lock: { ar: 'قفل ذكي', en: 'a smart lock' },
  alexa: { ar: 'Amazon Alexa', en: 'Amazon Alexa' },
  ir: { ar: 'ريموت IR', en: 'an IR remote' },
  gas: { ar: 'حساس غاز', en: 'a gas sensor' },
};

export type PackageFit =
  | { kind: 'channels'; channels: number; home: 'apartment' | 'large' | null }
  | { kind: 'superset'; base: SmartHomePackage; extras: SmartHomePackageItem[] };

/**
 * A package that has the same channels as a smaller package plus new items reads "everything in <smaller> + <items>"
 * (Premium = Plus + a smart lock). Any other package reads "up to N channels", with an example home from the capacity:
 * up to 16 channels = a 6-room apartment (the simulator's apartment preset is 13), up to 32 = a duplex or villa (19 and
 * 31). Above 32 no example is given. A package with no 16R gets no fit line.
 */
export function packageFit(entry: SmartHomePackage, packages: readonly SmartHomePackage[] = SMART_HOME_PACKAGES): PackageFit | null {
  const capacity = packageChannels(entry);
  if (capacity <= 0) return null;
  const quantity = (pkg: SmartHomePackage, key: PackageItemKey) => pkg.items.filter((item) => item.key === key).reduce((total, item) => total + item.quantity, 0);
  const bases = packages.filter((other) =>
    other.id !== entry.id
    && packageChannels(other) === capacity
    && other.items.every((item) => quantity(entry, item.key) >= quantity(other, item.key))
    && entry.items.some((item) => quantity(other, item.key) === 0));
  // the closest base: the one with the most items
  const base = bases.sort((a, b) => b.items.length - a.items.length)[0];
  if (base) return { kind: 'superset', base, extras: entry.items.filter((item) => quantity(base, item.key) === 0) };
  return { kind: 'channels', channels: capacity, home: capacity <= 16 ? 'apartment' : capacity <= 32 ? 'large' : null };
}

/** The apartment example: the simulator's apartment preset has 6 rooms. */
export const FIT_APARTMENT_ROOMS = 6;

/** «لحد 16 قناة، زي شقة 6 أوض» · «لحد 32 قناة، زي دوبلكس أو فيلا» · «كل اللي في Plus + قفل ذكي» (and the English twins). */
export function packageFitLine(entry: SmartHomePackage, locale: Locale, packages: readonly SmartHomePackage[] = SMART_HOME_PACKAGES): string | null {
  const fit = packageFit(entry, packages);
  if (!fit) return null;
  if (fit.kind === 'superset') {
    const extras = fit.extras.map((item) => (FIT_EXTRA[item.key] ?? item.name)[locale]).join(locale === 'ar' ? ' و' : ' and ');
    return locale === 'ar' ? `كل اللي في ${packageText(fit.base.name, locale)} + ${extras}` : `Everything in ${packageText(fit.base.name, locale)} + ${extras}`;
  }
  const upTo = locale === 'ar' ? `لحد ${channels(fit.channels, locale)}` : `Up to ${channels(fit.channels, locale)}`;
  if (fit.home === 'apartment') return locale === 'ar' ? `${upTo}، زي شقة ${rooms(FIT_APARTMENT_ROOMS, locale)}` : `${upTo}, like a ${FIT_APARTMENT_ROOMS}-room apartment`;
  if (fit.home === 'large') return locale === 'ar' ? `${upTo}، زي دوبلكس أو فيلا` : `${upTo}, like a duplex or villa`;
  return upTo;
}

/** Muted line under the fit lines, and the channel definition under the first «قناة» on a page. */
export const PACKAGE_FIT_NOTE: LocalText = { ar: 'تقدير، والمهندس بيأكد في الزيارة', en: 'An estimate; the engineer confirms it at the visit' };
export const CHANNEL_DEFINITION: LocalText = { ar: 'القناة = خط نور أو جهاز واحد', en: '1 channel = 1 light line or device' };
