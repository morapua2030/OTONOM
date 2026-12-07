import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAFF_ROLES } from '@otonom/domain';
import { ACCOUNT_PAGE, HIDDEN_PAGES, isCurrent, menuFor, NAV } from '../src/admin-ui/nav-model.ts';

/**
 * R3 menu by role (execution/evidence/r3-20261122/01-ADMIN-INVENTORY.md §2): a page shows when the role can work on it
 * (can(role, …)), a group when one of its pages shows; everyone has Home, Account security and Sign out.
 */
const EXPECTED: Record<(typeof STAFF_ROLES)[number], Array<[string, string[]]>> = {
  OWNER: [
    ['home', ['home']],
    ['bookings', ['leads', 'orders', 'contractors', 'customers', 'siteNumbers']],
    ['catalog', ['packages', 'controllers', 'prices']],
    ['photos', ['media']],
    ['site', ['announcement', 'faqs', 'contact', 'simRoutines', 'simRules', 'privacy', 'returns']],
    ['settings', ['bookingForm', 'store', 'users', 'reports', 'settings', 'hidden']],
  ],
  ADMIN: [
    ['home', ['home']],
    ['bookings', ['leads', 'orders', 'contractors', 'customers', 'siteNumbers']],
    ['catalog', ['packages', 'controllers', 'prices']],
    ['photos', ['media']],
    ['site', ['announcement', 'faqs', 'contact', 'simRoutines', 'privacy', 'returns']],
    ['settings', ['reports']],
  ],
  // R10 (C4): every staff role works on contractors; R10 (B): every staff role sees «الأسعار» (editing is checked there)
  ENGINEER: [['home', ['home']], ['bookings', ['contractors']], ['catalog', ['prices']]],
  STORE: [['home', ['home']], ['bookings', ['contractors']], ['catalog', ['prices']]],
  EDITOR: [
    ['home', ['home']],
    ['bookings', ['contractors']],
    ['catalog', ['packages', 'controllers', 'prices']],
    ['photos', ['media']],
    ['site', ['announcement', 'faqs', 'contact', 'simRoutines', 'privacy', 'returns']],
  ],
  SALES: [
    ['home', ['home']],
    ['bookings', ['leads', 'orders', 'contractors', 'customers', 'siteNumbers']],
    ['catalog', ['prices']],
  ],
};

test('the menu of every staff role equals the table', () => {
  for (const role of STAFF_ROLES) {
    const got = menuFor(role).map((g) => [g.key, g.pages.map((p) => p.key)]);
    assert.deepEqual(got, EXPECTED[role], role);
  }
});

test('SALES sees Home, Bookings and «الأسعار» only; nobody without a role sees anything', () => {
  // R10 (B): «الأسعار» (read-only for SALES) is the only catalog page every staff role sees
  assert.deepEqual(menuFor('SALES').map((g) => g.key), ['home', 'bookings', 'catalog']);
  assert.deepEqual(menuFor('SALES').find((g) => g.key === 'catalog')?.pages.map((p) => p.key), ['prices']);
  assert.deepEqual(menuFor(undefined), []);
  assert.deepEqual(menuFor('CUSTOMER').map((g) => g.key), ['home']);
});

test('the 6 groups keep their order, names are unique, and Account security is for everyone', () => {
  assert.deepEqual(NAV.map((g) => g.key), ['home', 'bookings', 'catalog', 'photos', 'site', 'settings']);
  const hrefs = NAV.flatMap((g) => g.pages.map((p) => p.href));
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(ACCOUNT_PAGE.perms, 'staff');
});

test('hidden pages are hidden from the menu only and listed (routes kept)', () => {
  const inMenu = new Set(NAV.flatMap((g) => g.pages.map((p) => p.href)));
  assert.equal(HIDDEN_PAGES.length, 14);
  for (const h of HIDDEN_PAGES) assert.equal(inMenu.has(h.href), false, h.href);
  for (const slug of ['pages', 'claims', 'case-studies', 'consents', 'organisations', 'contacts', 'rfqs', 'opportunities', 'private-files']) {
    assert.ok(HIDDEN_PAGES.some((h) => h.href === `/admin/collections/${slug}`), slug);
  }
  for (const view of ['/admin/workspace', '/admin/store-ops', '/admin/service-desk', '/admin/product-drafts', '/admin/content-review']) {
    assert.ok(HIDDEN_PAGES.some((h) => h.href === view), view);
  }
});

test('the current row follows the address (Home only for /admin and /admin/overview)', () => {
  const home = NAV[0].pages[0];
  const leads = NAV[1].pages[0];
  assert.equal(isCurrent(home, '/admin'), true);
  assert.equal(isCurrent(home, '/admin/overview'), true);
  assert.equal(isCurrent(home, '/admin/collections/leads'), false);
  assert.equal(isCurrent(leads, '/admin/collections/leads/12'), true);
  assert.equal(isCurrent(leads, '/admin/collections/leads-export'), false);
});
