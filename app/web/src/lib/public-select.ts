/**
 * R10 (A2, management 2026-12-07): the exact fields every public read takes from the database. Public loaders pass
 * these to Payload as `select`, so a field added later (a contractor price, an internal note, a B2B order field) can
 * never reach a visitor's page, RSC payload or API answer by accident: it has to be added here, on purpose, and
 * test/r10-leak.test.ts refuses any B2B field name in these lists.
 *
 * Field names only (no values); safe to import anywhere. The public site never reads the price lists, their history or
 * the contractors at all.
 */
import type {
  AnnouncementSelect, CatalogControllersSelect, CatalogPackagesSelect, ContactSettingsSelect, IntakeSettingsSelect, OrdersSelect,
  PrivacyPolicySelect, ReturnsPolicySelect, ServiceFaqsSelect, SimRoutinesSelect, SimRulesSelect, StoreSettingsSelect,
} from '../payload-types.ts';

/** lib/site-content.ts `packagesFrom` (the item photo is not shown on the site). */
export const PACKAGES_SELECT = {
  packageId: true, nameAr: true, nameEn: true, priceEgp: true, mostComplete: true, badgeAr: true, badgeEn: true,
  items: { key: true, nameAr: true, nameEn: true, quantity: true, model: true },
  order: true, active: true,
} as const satisfies CatalogPackagesSelect<true>;

/** lib/site-content.ts `controllersFrom` (the photo is populated with the media read access: APPROVED only). */
export const CONTROLLERS_SELECT = {
  model: true, nameAr: true, nameEn: true, channels: true, noteAr: true, noteEn: true, inPackages: true, photo: true, priceEgp: true, available: true,
} as const satisfies CatalogControllersSelect<true>;

export const ROUTINES_SELECT = {
  routineId: true, titleAr: true, titleEn: true, triggerAr: true, triggerEn: true,
  steps: { textAr: true, textEn: true, device: true, room: true },
  requires: true, premium: true, order: true, active: true,
} as const satisfies SimRoutinesSelect<true>;

export const FAQS_SELECT = {
  service: true, questionAr: true, questionEn: true, answerAr: true, answerEn: true, order: true, active: true,
} as const satisfies ServiceFaqsSelect<true>;

export const CONTACT_SELECT = {
  phoneE164: true, whatsappE164: true, email: true, addressAr: true, addressEn: true, hoursAr: true, hoursEn: true,
  socials: { network: true, url: true },
  _status: true,
} as const satisfies ContactSettingsSelect<true>;

export const ANNOUNCEMENT_SELECT = {
  enabled: true, textAr: true, textEn: true, link: true, activeFrom: true, activeTo: true, _status: true,
} as const satisfies AnnouncementSelect<true>;

export const SIM_RULES_SELECT = { acChannels: true, channelsPerDevice: true, engineerReviewAbove: true, _status: true } as const satisfies SimRulesSelect<true>;

export const PRIVACY_SELECT = {
  bodyAr: true, bodyEn: true, lastUpdated: true, approved: true, approvedAt: true,
  ordersSectionAr: true, ordersSectionEn: true, ordersApproved: true, ordersApprovedAt: true,
  accountsSectionAr: true, accountsSectionEn: true, accountsApproved: true, accountsApprovedAt: true,
} as const satisfies PrivacyPolicySelect<true>;

export const RETURNS_SELECT = { bodyAr: true, bodyEn: true, lastUpdated: true, approved: true, updatedAt: true } as const satisfies ReturnsPolicySelect<true>;

/** Staff-only global: only the on/off switch is used. */
export const INTAKE_SELECT = { enabled: true } as const satisfies IntakeSettingsSelect<true>;

/** Staff-only global: the public parts of the store (lib/site-content.ts `storeFrom`); never the alert number. */
export const STORE_PUBLIC_SELECT = {
  open: true, freeDelivery: true, fees: { governorate: true, feeEgp: true }, cod: true, vodafoneCash: true, instapay: true, vodafoneNumber: true, instapayHandle: true,
} as const satisfies StoreSettingsSelect<true>;

/** The order endpoint's server-side state (endpoints/store.ts `storeState`): the public parts plus the alert switch. */
export const STORE_SERVER_SELECT = { ...STORE_PUBLIC_SELECT, alertOn: true, alertPhone: true } as const satisfies StoreSettingsSelect<true>;

/** endpoints/store.ts `storeState`: the approval switches only. */
export const PRIVACY_FLAGS_SELECT = { approved: true, ordersApproved: true, accountsApproved: true } as const satisfies PrivacyPolicySelect<true>;
export const RETURNS_FLAGS_SELECT = { approved: true } as const satisfies ReturnsPolicySelect<true>;
/** endpoints/store.ts `storeState`: the server's price and availability of each board. */
export const STORE_CATALOG_SELECT = { model: true, priceEgp: true, available: true } as const satisfies CatalogControllersSelect<true>;

/**
 * An order as the customer may see it («تابع طلبك», «حسابي», the order receipt): its own lines and totals, progress,
 * payment, governorate and the mobile (masked by trackView; compared on /api/track). Never the price list, the
 * customer type, the contractor or anything about an extra discount other than the approved amount in the total.
 */
export const ORDER_PUBLIC_SELECT = {
  code: true, status: true, createdAt: true, confirmedAt: true, shippedAt: true, deliveredAt: true, cancelledAt: true,
  items: { kind: true, model: true, packageId: true, qty: true, unitEgp: true, lineEgp: true },
  subtotalEgp: true, discountEgp: true, deliveryEgp: true, totalEgp: true, payment: true, governorate: true, phone: true, locale: true,
} as const satisfies OrdersSelect<true>;

/** Every public select list, by name (test/r10-leak.test.ts checks them all). */
export const PUBLIC_SELECTS = {
  PACKAGES_SELECT, CONTROLLERS_SELECT, ROUTINES_SELECT, FAQS_SELECT, CONTACT_SELECT, ANNOUNCEMENT_SELECT, SIM_RULES_SELECT, PRIVACY_SELECT,
  RETURNS_SELECT, INTAKE_SELECT, STORE_PUBLIC_SELECT, STORE_SERVER_SELECT, PRIVACY_FLAGS_SELECT, RETURNS_FLAGS_SELECT, STORE_CATALOG_SELECT, ORDER_PUBLIC_SELECT,
} as const;
