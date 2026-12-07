/**
 * Admin-managed site content with a built-in fallback (final release, owner 2026-11-04).
 *
 * `DEFAULT_SITE_CONTENT` is exactly what the site showed before the admin integration (the code registries), and the
 * production seed publishes exactly these values, so nothing visible changes at release. `loadSiteContent()` reads
 * the PUBLISHED admin content through Payload's Local API (read access applies: published only), validates it, and
 * falls back per section to the built-in values when nothing is published, when a value is invalid, or when the
 * database is unreachable or slow (6 s, then 15 s on the built-in values). The result is cached under the
 * `site-content` tag that every publish expires.
 */
import type { Locale } from './i18n.ts';
import { ADDRESS, PHONE_E164, setActiveContact } from './contact.ts';
import { PRODUCTS, PRODUCT_MODELS, type ProductModel } from './products.ts';
import { PACKAGE_ITEM_KEYS, SMART_HOME_PACKAGE_IDS, SMART_HOME_PACKAGES, type PackageItemKey, type SmartHomePackage, type SmartHomePackageId } from './smart-home-packages.ts';
import { SITE_COPY } from './site-copy.ts';
import { SIMD } from './simulator/copy.ts';
import { AC_CHANNELS, CHANNELS_PER_DEVICE, ENGINEER_REVIEW_ABOVE, RORDER, routine, type RoutineId } from './simulator/rules.ts';
import { REQUIRES, SEED_REQUIRES, SEED_STEPS, STEP_DEVICES, STEP_ROOMS, type Requires, type RoutineStep, type StepDevice, type StepRoom } from './simulator/steps.ts';
import { PRIVACY_DRAFT } from './privacy-draft.ts';
import { SITE_CONTENT_TAG } from './content-workflow.ts';
import { DEFAULT_PRICES, storeRulesFrom, storeVisible, validPrice, type Governorate, type PaymentMethod } from './store.ts';
import { ANNOUNCEMENT_SELECT, CONTACT_SELECT, CONTROLLERS_SELECT, FAQS_SELECT, INTAKE_SELECT, PACKAGES_SELECT, PRIVACY_SELECT, RETURNS_SELECT, ROUTINES_SELECT, SIM_RULES_SELECT, STORE_PUBLIC_SELECT } from './public-select.ts';

export type Pair = { ar: string; en: string };
/** An approved admin-uploaded image (owner 2026-11-15): its URL, bilingual alt text and intrinsic size. */
export type MediaImage = { url: string; alt: Pair; width: number; height: number };
export type ServiceKey = 'iot' | 'soft' | 'custom';
export const SERVICE_KEYS: readonly ServiceKey[] = ['iot', 'soft', 'custom'];

export type SiteContent = {
  packages: SmartHomePackage[];
  controllers: Record<ProductModel, { name: Pair; channels: number; note: Pair | null; inPackages: boolean; photo?: MediaImage | null; priceEgp: number | null; available: boolean }>;
  contact: { phoneE164: string; whatsappE164: string; email: string | null; address: Pair; hours: Pair | null; socials: Array<{ network: string; url: string }> };
  announcement: { text: Pair; link: string | null } | null;
  /** R8: `steps` and `requires` (an empty or invalid list uses the built-in table, lib/simulator/steps.ts). */
  routines: Array<{ id: RoutineId; title: Pair; trigger: Pair; steps: RoutineStep[]; requires: Requires; premium: boolean }>;
  faqs: Record<ServiceKey, Array<{ q: Pair; a: Pair }>>;
  simRules: { acChannels: number; channelsPerDevice: number; engineerReviewAbove: number };
  privacy: { approved: boolean; body: Pair; lastUpdated: string; ordersApproved?: boolean; ordersSection?: Pair | null; accountsApproved?: boolean; accountsSection?: Pair | null };
  /** R5 store: public parts only (the alert number never leaves the server). Closed unless everything is approved. */
  store: { visible: boolean; /** R6: customer accounts (store visible AND the privacy accounts part approved) */ accounts: boolean; freeDelivery: boolean; fees: Partial<Record<Governorate, number>>; methods: Record<PaymentMethod, boolean>; vodafoneNumber: string | null; instapayHandle: string | null };
  returns: { approved: boolean; body: Pair; lastUpdated: string } | null;
  intakeEnabled: boolean;
  /** Which sections came from the admin (the rest are the built-in values). */
  fromAdmin: string[];
};

const builtinSteps = (id: RoutineId): RoutineStep[] => SEED_STEPS[id].map(({ ar, en, device, room }) => ({ ar, en, device, room }));

/** R8: the admin's steps of one routine, or null when the list is empty or a step is not valid (the built-in table is used). */
export function stepsFrom(raw: unknown): RoutineStep[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out: RoutineStep[] = [];
  for (const r of raw as Array<Record<string, unknown> | null>) {
    const ar = typeof r?.textAr === 'string' ? r.textAr.trim() : '', en = typeof r?.textEn === 'string' ? r.textEn.trim() : '';
    if (!ar || !en || ar.length > 200 || en.length > 200) return null;
    const device = (STEP_DEVICES as readonly unknown[]).includes(r?.device) ? (r?.device as StepDevice) : 'none';
    const room = (STEP_ROOMS as readonly unknown[]).includes(r?.room) ? (r?.room as StepRoom) : 'any';
    out.push({ ar, en, device, room });
  }
  return out;
}

const faqOf = (locale: Locale, key: ServiceKey) => ((SITE_COPY as any)[locale].svc[key].faq as Array<[string, string]>) ?? [];

/** Exactly the values the site showed before the admin integration. */
export const DEFAULT_SITE_CONTENT: SiteContent = Object.freeze({
  packages: SMART_HOME_PACKAGES.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i })) })),
  controllers: Object.fromEntries(
    PRODUCTS.map((p) => [p.model, { name: { ar: p.name, en: p.name }, channels: p.channels, note: null, inPackages: p.model === '16r', priceEgp: DEFAULT_PRICES[p.model], available: true }]),
  ) as SiteContent['controllers'],
  contact: { phoneE164: PHONE_E164, whatsappE164: PHONE_E164, email: null, address: { ar: ADDRESS.ar, en: ADDRESS.en }, hours: null, socials: [] },
  announcement: null,
  routines: RORDER.map((id) => ({
    id,
    title: { ar: SIMD.ar.routines[id].t, en: SIMD.en.routines[id].t },
    trigger: { ar: SIMD.ar.routines[id].tr, en: SIMD.en.routines[id].tr },
    steps: builtinSteps(id),
    requires: SEED_REQUIRES[id],
    premium: routine(id).lock === 'all',
  })),
  faqs: Object.fromEntries(
    SERVICE_KEYS.map((k) => [k, faqOf('ar', k).map(([q, a], i) => ({ q: { ar: q, en: faqOf('en', k)[i]?.[0] ?? '' }, a: { ar: a, en: faqOf('en', k)[i]?.[1] ?? '' } }))]),
  ) as SiteContent['faqs'],
  simRules: { acChannels: AC_CHANNELS, channelsPerDevice: CHANNELS_PER_DEVICE, engineerReviewAbove: ENGINEER_REVIEW_ABOVE },
  privacy: { approved: false, body: { ar: PRIVACY_DRAFT.ar, en: PRIVACY_DRAFT.en }, lastUpdated: '2026-11-04' },
  intakeEnabled: false,
  store: { visible: false, accounts: false, freeDelivery: true, fees: {}, methods: { cod: false, vodafone_cash: false, instapay: false }, vodafoneNumber: null, instapayHandle: null },
  returns: null,
  fromAdmin: [],
}) as SiteContent;

// ---- Validation of published admin data (anything invalid keeps the built-in section) ----------------------------
const s = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const pairOf = (doc: any, name: string, max?: number): Pair | null => {
  const ar = s(doc?.[`${name}Ar`], max), en = s(doc?.[`${name}En`], max);
  return ar && en ? { ar, en } : null;
};
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
const E164 = /^\+[1-9]\d{7,14}$/;
const SAFE_LINK = /^(\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/;

export function packagesFrom(docs: any[]): SmartHomePackage[] | null {
  const out: Array<SmartHomePackage & { order: number }> = [];
  for (const d of docs) {
    if (d?.active === false) continue;
    const id = d?.packageId as SmartHomePackageId;
    const name = pairOf(d, 'name', 40);
    const price = int(d?.priceEgp, 1000, 1_000_000);
    if (!(SMART_HOME_PACKAGE_IDS as readonly string[]).includes(id) || !name || !price) return null;
    const items: SmartHomePackage['items'] = [];
    for (const it of Array.isArray(d.items) ? d.items : []) {
      const key = it?.key as PackageItemKey;
      const iname = pairOf(it, 'name', 60);
      const qty = int(it?.quantity, 1, 20);
      if (!(PACKAGE_ITEM_KEYS as readonly string[]).includes(key) || !iname || !qty) return null;
      const model = (PRODUCT_MODELS as readonly string[]).includes(it?.model) ? (it.model as ProductModel) : undefined;
      items.push(model ? { key, name: iname, quantity: qty, model } : { key, name: iname, quantity: qty });
    }
    if (!items.length) return null;
    const badge = d.mostComplete ? pairOf(d, 'badge', 40) : null;
    out.push({ id, name, priceEgp: price, ...(badge ? { badge } : {}), items, order: typeof d.order === 'number' ? d.order : 0 });
  }
  if (!out.length || new Set(out.map((p) => p.id)).size !== out.length) return null;
  return out.sort((a, b) => a.order - b.order).map(({ order: _order, ...p }) => p);
}

const BLOB_MEDIA_URL = /^https:\/\/[a-z\d]+\.public\.blob\.vercel-storage\.com\/[^\s"'<>\\]+$/;
const LOCAL_MEDIA_URL = /^(?:https?:\/\/[^/\s"'<>\\]+)?(\/api\/media\/file\/[^\s"'<>\\?#]+)$/;

/** This project's Blob URL as is; the local file route (development, tests) reduced to a same-origin path. */
function publicMediaUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 1000) return null;
  if (BLOB_MEDIA_URL.test(v)) return v;
  return LOCAL_MEDIA_URL.exec(v)?.[1] ?? null;
}

/**
 * A populated media document that the public may see: APPROVED, served from this project's Blob store (or the local
 * file route in development), with alt text in both languages. Anything else shows the built-in product photo.
 */
export function mediaImageFrom(m: any): MediaImage | null {
  if (!m || typeof m !== 'object' || m.status !== 'APPROVED') return null;
  const url = publicMediaUrl(m.url);
  const ar = s(m.alt?.ar, 300), en = s(m.alt?.en, 300);
  const width = int(m.width, 16, 10_000) ?? 1254, height = int(m.height, 16, 10_000) ?? 1254;
  return url && ar && en ? { url, alt: { ar, en }, width, height } : null;
}

export function controllersFrom(docs: any[]): SiteContent['controllers'] | null {
  const base = { ...DEFAULT_SITE_CONTENT.controllers };
  let any = false;
  for (const d of docs) {
    const model = d?.model as ProductModel;
    if (!(PRODUCT_MODELS as readonly string[]).includes(model)) return null;
    const name = pairOf(d, 'name', 60);
    const channels = int(d?.channels, 1, 64);
    if (!name || !channels) return null;
    base[model] = { name, channels, note: pairOf(d, 'note', 400), inPackages: !!d.inPackages, photo: mediaImageFrom(d.photo), priceEgp: validPrice(d.priceEgp) ? d.priceEgp : null, available: d.available !== false };
    any = true;
  }
  return any ? base : null;
}

export function routinesFrom(docs: any[]): SiteContent['routines'] | null {
  const out: Array<SiteContent['routines'][number] & { order: number }> = [];
  for (const d of docs) {
    if (d?.active === false) continue;
    const id = d?.routineId as RoutineId;
    if (!(RORDER as readonly string[]).includes(id)) return null;
    const title = pairOf(d, 'title', 60), trigger = pairOf(d, 'trigger', 120);
    if (!title || !trigger) return null;
    // R8: the old `actions` texts are no longer read; empty or invalid steps use the built-in table for this routine
    // (an admin save always has at least one step, so empty steps mean a never-seeded row: its `requires` is only the
    // column default and the built-in one is used with the built-in steps)
    const steps = stepsFrom(d.steps);
    const requires: Requires = steps && (REQUIRES as readonly string[]).includes(d.requires) ? d.requires : SEED_REQUIRES[id];
    out.push({ id, title, trigger, steps: steps ?? builtinSteps(id), requires, premium: !!d.premium, order: typeof d.order === 'number' ? d.order : 0 });
  }
  if (!out.length) return null;
  return out.sort((a, b) => a.order - b.order).map(({ order: _o, ...r }) => r);
}

export function faqsFrom(docs: any[]): SiteContent['faqs'] | null {
  const out: Record<ServiceKey, Array<{ q: Pair; a: Pair; order: number }>> = { iot: [], soft: [], custom: [] };
  for (const d of docs) {
    if (d?.active === false) continue;
    const key = d?.service as ServiceKey;
    const q = pairOf(d, 'question', 200), a = pairOf(d, 'answer', 1200);
    if (!SERVICE_KEYS.includes(key) || !q || !a) return null;
    out[key].push({ q, a, order: typeof d.order === 'number' ? d.order : 0 });
  }
  if (!SERVICE_KEYS.some((k) => out[k].length)) return null;
  // a service with no published FAQ keeps its built-in questions
  return Object.fromEntries(
    SERVICE_KEYS.map((k) => [k, out[k].length ? out[k].sort((x, y) => x.order - y.order).map(({ q, a }) => ({ q, a })) : DEFAULT_SITE_CONTENT.faqs[k]]),
  ) as SiteContent['faqs'];
}

export function contactFrom(g: any): SiteContent['contact'] | null {
  if (!g || !E164.test(g.phoneE164 ?? '') || !E164.test(g.whatsappE164 ?? '')) return null;
  const address = pairOf(g, 'address', 200);
  if (!address) return null;
  const email = typeof g.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email) ? g.email : null;
  const socials = (Array.isArray(g.socials) ? g.socials : [])
    .filter((x: any) => typeof x?.url === 'string' && /^https:\/\/[^\s]+$/.test(x.url) && typeof x?.network === 'string')
    .map((x: any) => ({ network: x.network, url: x.url }));
  return { phoneE164: g.phoneE164, whatsappE164: g.whatsappE164, email, address, hours: pairOf(g, 'hours', 120), socials };
}

export function announcementFrom(g: any, now = new Date()): SiteContent['announcement'] {
  if (!g?.enabled) return null;
  const text = pairOf(g, 'text', 160);
  if (!text) return null;
  if (g.activeFrom && now < new Date(g.activeFrom)) return null;
  if (g.activeTo && now > new Date(g.activeTo)) return null;
  const link = typeof g.link === 'string' && SAFE_LINK.test(g.link) ? g.link : null;
  return { text, link };
}

export function simRulesFrom(g: any): SiteContent['simRules'] | null {
  const ac = int(g?.acChannels, 0, 4), dev = int(g?.channelsPerDevice, 1, 4), eng = int(g?.engineerReviewAbove, 16, 256);
  return ac === null || dev === null || eng === null ? null : { acChannels: ac, channelsPerDevice: dev, engineerReviewAbove: eng };
}

/** A stored date as the Cairo calendar day (YYYY-MM-DD), whatever the server time zone. */
export function cairoDate(v: unknown): string | null {
  if (typeof v !== 'string' && !(v instanceof Date)) return null;
  const d = new Date(v as string);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function privacyFrom(g: any): SiteContent['privacy'] | null {
  const body = pairOf(g, 'body', 12000);
  if (!body) return null;
  // R8: «آخر تحديث» is the newest of the text date and the approval times (YYYY-MM-DD in Cairo; no backfill)
  const dates = [g?.lastUpdated, g?.approvedAt, g?.ordersApprovedAt, g?.accountsApprovedAt].map(cairoDate).filter((x): x is string => !!x);
  const lastUpdated = dates.length ? dates.reduce((a, b) => (b > a ? b : a)) : DEFAULT_SITE_CONTENT.privacy.lastUpdated;
  return { approved: g?.approved === true, body, lastUpdated, ordersApproved: g?.ordersApproved === true, ordersSection: pairOf(g, 'ordersSection', 4000), accountsApproved: g?.accountsApproved === true, accountsSection: pairOf(g, 'accountsSection', 4000) };
}

export function returnsFrom(g: Record<string, unknown> | null | undefined): SiteContent['returns'] {
  const body = pairOf(g, 'body', 12000);
  if (!body) return null;
  return { approved: g?.approved === true, body, lastUpdated: cairoDate(g?.lastUpdated) ?? cairoDate(g?.updatedAt) ?? '' };
}

/** The public part of the store settings; closed unless the store is on AND the privacy (with its orders part) and returns texts are approved. */
export function storeFrom(g: (NonNullable<Parameters<typeof storeRulesFrom>[0]> & { vodafoneNumber?: unknown; instapayHandle?: unknown }) | null | undefined, privacy: SiteContent['privacy'], returns: SiteContent['returns']): SiteContent['store'] {
  const r = storeRulesFrom(g);
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
  const visible = storeVisible({ open: r.open, privacyApproved: privacy.approved, ordersPrivacyApproved: privacy.ordersApproved === true, returnsApproved: returns?.approved === true });
  return {
    visible,
    accounts: visible && privacy.accountsApproved === true,
    freeDelivery: r.freeDelivery, fees: r.fees, methods: r.methods, vodafoneNumber: s(g?.vodafoneNumber, 20), instapayHandle: s(g?.instapayHandle, 80),
  };
}

// ---- Reading -----------------------------------------------------------------------------------------------------
/** Covers Payload's first initialisation on a cold instance; a slower read uses the built-in values instead. */
const READ_TIMEOUT_MS = 6000;

async function readPublished(): Promise<SiteContent> {
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')]);
  const payload = await getPayload({ config });
  // R10 (A2): every read names its fields (lib/public-select.ts), so nothing else stored on a document reaches the site.
  const list = (collection: string, select: Record<string, unknown>, withMedia = false) =>
    payload
      // Controllers populate their photo (read access applies: only APPROVED media) with both alt languages.
      .find({ collection: collection as any, select, draft: false, overrideAccess: false, depth: withMedia ? 1 : 0, ...(withMedia ? { locale: 'all' } : {}), limit: 200, pagination: false } as any)
      .then((r: any) => r.docs as any[]);
  const global = (slug: string, select: Record<string, unknown>, overrideAccess = false) => payload.findGlobal({ slug: slug as any, select, draft: false, overrideAccess, depth: 0 } as any).catch(() => null);
  const [pk, ct, rt, fq, contact, ann, rules, privacy, intake, store, returns] = await Promise.all([
    list('catalog-packages', PACKAGES_SELECT),
    list('catalog-controllers', CONTROLLERS_SELECT, true),
    list('sim-routines', ROUTINES_SELECT),
    list('service-faqs', FAQS_SELECT),
    global('contact-settings', CONTACT_SELECT),
    global('announcement', ANNOUNCEMENT_SELECT),
    global('sim-rules', SIM_RULES_SELECT),
    global('privacy-policy', PRIVACY_SELECT),
    global('intake-settings', INTAKE_SELECT, true), // staff-only read access; only the on/off value is used
    global('store-settings', STORE_PUBLIC_SELECT, true), // staff-only read access; only the public parts are read (storeFrom)
    global('returns-policy', RETURNS_SELECT),
  ]);
  return mergeContent({ packages: pk, controllers: ct, routines: rt, faqs: fq, contact, announcement: ann, simRules: rules, privacy, intake, store: store as unknown as Parameters<typeof storeFrom>[0], returns: returns as unknown as Parameters<typeof returnsFrom>[0] });
}

/** Builds the site content from raw published data; every section falls back to the built-in value on its own. */
export function mergeContent(raw: { packages?: any[]; controllers?: any[]; routines?: any[]; faqs?: any[]; contact?: any; announcement?: any; simRules?: any; privacy?: any; intake?: any; store?: Parameters<typeof storeFrom>[0]; returns?: Parameters<typeof returnsFrom>[0] }, now = new Date()): SiteContent {
  const d = DEFAULT_SITE_CONTENT;
  const fromAdmin: string[] = [];
  const pick = <T,>(name: string, value: T | null | undefined, fallback: T): T => {
    if (value === null || value === undefined) return fallback;
    fromAdmin.push(name);
    return value;
  };
  const isPublished = (g: any) => g && (g._status === undefined || g._status === 'published');
  return {
    packages: pick('packages', raw.packages?.length ? packagesFrom(raw.packages) : null, d.packages),
    controllers: pick('controllers', raw.controllers?.length ? controllersFrom(raw.controllers) : null, d.controllers),
    routines: pick('routines', raw.routines?.length ? routinesFrom(raw.routines) : null, d.routines),
    faqs: pick('faqs', raw.faqs?.length ? faqsFrom(raw.faqs) : null, d.faqs),
    contact: pick('contact', isPublished(raw.contact) ? contactFrom(raw.contact) : null, d.contact),
    announcement: isPublished(raw.announcement) ? announcementFrom(raw.announcement, now) : null,
    simRules: pick('simRules', isPublished(raw.simRules) ? simRulesFrom(raw.simRules) : null, d.simRules),
    privacy: pick('privacy', raw.privacy ? privacyFrom(raw.privacy) : null, d.privacy),
    intakeEnabled: raw.intake?.enabled === true,
    returns: raw.returns ? returnsFrom(raw.returns) : null,
    store: storeFrom(raw.store, (raw.privacy && privacyFrom(raw.privacy)) || d.privacy, raw.returns ? returnsFrom(raw.returns) : null),
    fromAdmin,
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('SITE_CONTENT_TIMEOUT')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

let cachedLoader: (() => Promise<SiteContent>) | null = null;
/** After a failed read the site uses the built-in values for 15 seconds instead of waiting on the database again. */
let failedAt = 0;
const BACKOFF_MS = 15_000;

/** Published site content, cached under the `site-content` tag (expired by every publish); never throws. */
export async function loadSiteContent(): Promise<SiteContent> {
  if (Date.now() - failedAt < BACKOFF_MS) return DEFAULT_SITE_CONTENT;
  try {
    if (!cachedLoader) {
      const { unstable_cache } = await import('next/cache');
      // The cache key carries the database name, so servers sharing one build but pointing at different databases (test
      // clones, a restored backup) never read each other's snapshot. R10: v3 — the snapshot now has explicit field
      // lists (public-select.ts) and the new prices, so a deployment never reads a snapshot written by older code.
      cachedLoader = unstable_cache(() => withTimeout(readPublished(), READ_TIMEOUT_MS), ['site-content-v3', `db:${process.env.OTONOM_DB ?? 'default'}`], { tags: [SITE_CONTENT_TAG], revalidate: 300 });
    }
    const content = await cachedLoader();
    setActiveContact({ phoneE164: content.contact.phoneE164, whatsappE164: content.contact.whatsappE164, address: content.contact.address });
    return content;
  } catch (error) {
    failedAt = Date.now();
    console.warn(`[site-content] published content unavailable, built-in values used for 15 s: ${error instanceof Error ? error.message.slice(0, 160) : 'unknown error'}`);
    return DEFAULT_SITE_CONTENT;
  }
}

/** Text of a pair in the page locale. */
export const tx = (p: Pair, locale: Locale) => p[locale];
