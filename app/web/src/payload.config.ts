import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildConfig } from 'payload';
import { ar } from 'payload/i18n/ar';
import { en } from 'payload/i18n/en';
import { postgresAdapter } from '@payloadcms/db-postgres';
import { resendAdapter } from '@payloadcms/email-resend';
import { vercelBlobStorage } from '@payloadcms/storage-vercel-blob';
import { cmsPoolMax, POOL_CONNECT_TIMEOUT_MS } from '@otonom/domain';
import { collections } from './collections/index.ts';
import { Settings } from './globals/Settings.ts';
import { siteContentGlobals } from './collections/SiteContent.ts';
import { PriceList } from './collections/Pricing.ts';
import { endpoints } from './endpoints/index.ts';
import { finalReleaseEndpoints } from './endpoints/final-release.ts';
import { storeEndpoints } from './endpoints/store.ts';
import { customerEndpoints } from './endpoints/customer.ts';
import { contractorEndpoints } from './endpoints/contractors.ts';
import { priceEndpoints } from './endpoints/prices.ts';
import { staffOrderEndpoints } from './endpoints/staff-orders.ts';
import { cmsConnString, payloadSecret, SITE_URL, trustedCsrfOrigins } from './lib/server.ts';
import { protectedAdminOrigin, publicMarketingOnly } from './lib/deployment.ts';
import { blobStorageEnabled } from './lib/blob-origin.ts';
import { uploadAfterCommit } from './lib/deferred-upload.ts';
import { parseFromAddress, passwordResetEmailEnabled } from './lib/password-reset.ts';
import { PAYLOAD_TRANSLATIONS } from './admin-ui/copy.ts';
import { payloadDatePattern } from './admin-ui/format.ts';

const resetFrom = passwordResetEmailEnabled() ? parseFromAddress(process.env.OTONOM_EMAIL_FROM) : null;

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default buildConfig({
  secret: payloadSecret(),
  // Production marketing-only mode serves the admin on its own host (OTONOM_ADMIN_URL); everywhere else the site URL.
  serverURL: (publicMarketingOnly() && protectedAdminOrigin()) || SITE_URL,
  csrf: trustedCsrfOrigins(),
  admin: {
    user: 'users',
    // R3 (owner 2026-11-22): the OTONOM look, light only (admin-ui/admin-theme.css)
    theme: 'light',
    // Arabic by default; DateFormatProvider sets the pattern of the admin language («،» in Arabic, "," in English)
    dateFormat: payloadDatePattern('ar'),
    importMap: { baseDir: path.resolve(dirname) },
    components: {
      beforeLogin: ['/components/StaffLoginNotice#StaffLoginNotice'],
      // the menu: 6 groups by role + the language switch (navigation only; every page re-checks access)
      Nav: '/admin-ui/Nav#AdminNav',
      providers: ['/admin-ui/DateFormatProvider#DateFormatProvider'],
      graphics: { Logo: '/admin-ui/brand#AdminLogo', Icon: '/admin-ui/brand#AdminIcon' },
      // staff workspaces (each view re-checks MFA + permission; every action goes through the existing guarded endpoints)
      views: {
        dashboard: { Component: '/admin-ui/HomeView#HomeView' },
        // Home replaces the old overview; /admin/overview keeps working and shows Home
        overview: { Component: '/admin-ui/HomeView#OverviewHome', path: '/overview', exact: true },
        hiddenPages: { Component: '/admin-ui/HiddenPagesView#HiddenPagesView', path: '/hidden-pages', exact: true },
        contentReview: { Component: '/components/admin/ContentReviewView#ContentReviewView', path: '/content-review', exact: true },
        projectsWorkspace: { Component: '/components/admin/ProjectsView#ProjectsView', path: '/workspace', exact: true },
        kpiDashboard: { Component: '/components/admin/KpiView#KpiView', path: '/kpi', exact: true },
        storeOperations: { Component: '/components/admin/StoreView#StoreView', path: '/store-ops', exact: true },
        serviceDesk: { Component: '/components/admin/ServiceView#ServiceView', path: '/service-desk', exact: true },
        productDrafts: { Component: '/components/admin/ProductDraftsView#ProductDraftsView', path: '/product-drafts', exact: true },
        accountSecurity: { Component: '/components/admin/AccountSecurityView#AccountSecurityView', path: '/account-security', exact: true },
        sales: { Component: '/components/admin/SalesView#SalesView', path: '/sales', exact: true },
        // R10 (B): the two price lists (every staff role sees them; the Save is POST /api/prices)
        prices: { Component: '/components/admin/PricesView#PricesView', path: '/prices', exact: true },
        // R10 (D2): «طلبية جديدة» (leads.write; saved by POST /api/staff-orders); ?contractor=<id> preselects one
        newOrder: { Component: '/admin-ui/orders/NewOrderView#NewOrderView', path: '/new-order', exact: true },
        // R10 (E): bare A4 pages (no menu) that open the print dialog: ?tier=b2c|b2b&lang=ar|en (any staff) and
        // ?order=<id>&lang=ar|en (leads.read). Private + noindex headers in src/proxy.ts (lib/print-paths.ts).
        priceSheet: { Component: '/admin-ui/print/PriceSheetView#PriceSheetView', path: '/price-sheet', exact: true },
        orderQuote: { Component: '/admin-ui/print/QuoteView#QuoteView', path: '/quote', exact: true },
      },
    },
    meta: {
      titleSuffix: ' — OTONOM',
      icons: [
        { rel: 'icon', type: 'image/x-icon', url: '/brand/otonom/assets/icons/favicon.ico' },
        { rel: 'icon', type: 'image/png', url: '/brand/otonom/assets/icons/favicon-256.png' },
      ],
    },
    // never call gravatar.com: it would send a hash of every staff e-mail to a third party (privacy)
    avatar: 'default',
  },
  // R3: the admin speaks Arabic (default, right-to-left) and English; one switch in the menu and on the sign-in page.
  i18n: { supportedLanguages: { ar, en }, fallbackLanguage: 'ar', translations: PAYLOAD_TRANSLATIONS },
  // Document locking is off everywhere (2026-11-15 incident): Payload 3.90.2 reads the lock OUTSIDE the save's
  // transaction (checkDocumentLockStatus calls payload.db.find without req), so every save needed a second pool
  // connection and concurrent saves could deadlock the pool. Without locking a save uses only its own transaction.
  // Trade-off: the admin no longer warns that someone else is editing the same document.
  collections: collections.map((collection) => ({ ...collection, lockDocuments: false as const })),
  globals: [Settings, ...siteContentGlobals, PriceList].map((global) => ({ ...global, lockDocuments: false as const })),
  endpoints: [...endpoints, ...finalReleaseEndpoints, ...storeEndpoints, ...customerEndpoints, ...contractorEndpoints, ...priceEndpoints, ...staffOrderEndpoints],
  // expected business-rule refusals are not server faults (see lib/errors.ts BusinessRuleError)
  // custom error name (not in Payload's ErrorName union) — matched at runtime by err.name in logError
  loggingLevels: { BusinessRuleError: 'info' } as Record<string, 'info'>,
  localization: {
    locales: [
      { code: 'ar', label: 'العربية', rtl: true },
      { code: 'en', label: 'English' },
    ],
    defaultLocale: 'ar',
    fallback: false,
  },
  db: postgresAdapter({
    // Payload keeps one connection for itself and an admin save needs two more at once (lib: cmsPoolMax); waiting for a
    // connection fails after 10 s instead of hanging (2026-11-15 incident: every admin save deadlocked with 2).
    pool: { connectionString: cmsConnString(), max: cmsPoolMax(), connectionTimeoutMillis: POOL_CONNECT_TIMEOUT_MS },
    schemaName: 'cms',
    push: false,
    migrationDir: path.resolve(dirname, 'migrations'),
  }),
  // Password-reset e-mail only once Resend and a verified sender are configured (lib/password-reset.ts); otherwise
  // Payload has no e-mail transport and the reset request is refused with a clear code (Users beforeOperation).
  ...(resetFrom
    ? { email: resendAdapter({ apiKey: process.env.RESEND_API_KEY!.trim(), defaultFromAddress: resetFrom.address, defaultFromName: resetFrom.name }) }
    : {}),
  plugins: [
    // Public-site images survive deployments in Vercel Blob (owner 2026-11-15). The same columns exist everywhere
    // (alwaysInsertFields); development and tests keep using local disk. Private files never use Blob.
    // The upload runs after the save commits, never inside its transaction (audit X-05, lib/deferred-upload.ts). Object
    // names get their random suffix inside the save (Media beforeChange), so the adapter does not add one.
    uploadAfterCommit(vercelBlobStorage({
      enabled: blobStorageEnabled(),
      token: blobStorageEnabled() ? process.env.BLOB_READ_WRITE_TOKEN!.trim() : undefined,
      collections: { media: { disablePayloadAccessControl: true } },
      addRandomSuffix: false,
      alwaysInsertFields: true,
      cacheControlMaxAge: 30 * 24 * 60 * 60,
    }), 'media'),
  ],
  telemetry: false,
  graphQL: { disablePlaygroundInProduction: true },
  upload: { limits: { fileSize: 25 * 1024 * 1024 } },
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
});
