// R8 (owner 2026-11-30): «حسابي» signed in (PDF page 12). The layout is new (account card, order cards, inline delete
// confirm); the data logic is R6's (same profile fields and API calls, same delete). Rendered on the server with the
// real component, plus source checks for the page and the scoped CSS.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountPanel, orderStatusWord, type AccountOrder, type Profile } from '../src/components/account.tsx';
import { cairoTime, STEP_WORDS } from '../src/components/track.tsx';
import { GOVERNORATES } from '../src/lib/store.ts';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PROFILE: Profile = { email: 'someone.with.a.very.long.address+orders@example.com', name: 'Test', phone: '', governorate: 'giza', area: '', address: '' };
const ORDERS: AccountOrder[] = [
  { id: '3', code: 'ORD-2026-CCC333', at: '2026-11-29T21:30:00.000Z', status: 'DELIVERED', total: 'EGP 18,000', track: '/en/track?c=ORD-2026-CCC333&t=sig3' },
  { id: '2', code: 'ORD-2026-BBB222', at: '2026-11-20T08:05:00.000Z', status: 'NEW', total: 'EGP 9,000', track: '/en/track?c=ORD-2026-BBB222&t=sig2' },
  { id: '1', code: 'ORD-2026-AAA111', at: '2026-11-02T12:00:00.000Z', status: 'CANCELLED', total: 'EGP 4,500', track: '/en/track?c=ORD-2026-AAA111&t=sig1' },
];
const render = (locale: 'ar' | 'en', orders: AccountOrder[] = []) =>
  renderToStaticMarkup(createElement(AccountPanel, { locale, title: locale === 'ar' ? 'حسابي' : 'My account', profile: PROFILE, orders, governorates: GOVERNORATES }));
/** The opening tag and text of the first element with this data-testid. */
const tag = (html: string, id: string) => html.match(new RegExp(`<[a-z0-9]+[^>]*data-testid="${id}"[^>]*>`))?.[0] ?? '';
const text = (html: string, id: string) => {
  const m = html.match(new RegExp(`<([a-z0-9]+)[^>]*data-testid="${id}"[^>]*>([\\s\\S]*?)</\\1>`));
  return (m?.[2] ?? '').replace(/<[^>]+>/g, '').trim();
};
const count = (html: string, id: string) => html.split(`data-testid="${id}"`).length - 1;

const r8Block = (name: string) => { const v2 = readFileSync(new URL('../src/app/(site)/v2.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); const a = v2.indexOf(`/* ===== R8 ${name} `), b = v2.indexOf(`/* ===== end R8 ${name} ===== */`); assert.ok(a > -1 && b > a, `R8 ${name} block in v2.css`); return v2.slice(v2.indexOf('*/', a) + 2, b); };

test('signed in, no orders (AR): header row, account card, dashed empty card, delivery details, delete link', () => {
  const html = render('ar');
  assert.match(html, /<div class="acct-head"><h1>حسابي<\/h1><button type="button" class="btn secondary acct-logout" data-testid="account-logout">اخرج<\/button><\/div>/);
  assert.match(html, /<span class="acct-avatar" aria-hidden="true">s<\/span>/, 'the e-mail’s first letter');
  assert.match(html, /<p class="acct-muted">داخل بالإيميل<\/p><p class="acct-email"><bdi dir="ltr" data-testid="account-email">someone\.with\.a\.very\.long\.address\+orders@example\.com<\/bdi><\/p>/);
  assert.match(html, /<h2 class="acct-h2" id="[^"]+">طلباتي<\/h2>/);
  assert.equal(count(html, 'account-orders'), 0);
  assert.equal(text(html, 'account-orders-empty'), 'لسه مفيش طلبات على الحساب ده.شوف الكنترولرات');
  assert.match(html, /<a class="btn" href="\/ar\/products">شوف الكنترولرات<\/a>/);
  assert.match(html, /<h2 class="acct-h2" id="[^"]+">بيانات التوصيل<\/h2><p class="acct-muted">بنكتبها لك في الطلب الجاي علشان متكتبهاش تاني\.<\/p>/);
  assert.match(tag(html, 'account-save'), /^<button type="submit" class="btn booking-submit"/);
  assert.equal(text(html, 'account-save'), 'احفظ');
  assert.equal(text(html, 'account-delete-open'), 'امسح حسابي');
  assert.match(html, /<p class="acct-muted">هنطلب منك تأكيد الأول\.<\/p>/);
  assert.equal(text(html, 'account-delete-confirm'), 'امسح الحساب');
  assert.equal(text(html, 'account-delete-cancel'), 'لأ، رجوع');
  assert.match(html, /متأكد إنك عايز تمسح حسابك؟ طلباتك بتفضل عندنا\./);
  // the old R6 lines are gone
  assert.doesNotMatch(html, /لسه ما طلبتش حاجة|داخل بـ |أيوه، امسح/);
});

test('the delete toggle is a real button wired to an inline, hidden-until-opened panel', () => {
  const html = render('en');
  const open = tag(html, 'account-delete-open');
  const panel = tag(html, 'account-delete-panel');
  assert.match(open, /^<button type="button" class="acct-delete-open" aria-expanded="false" aria-controls="([^"]+)"/);
  const controls = open.match(/aria-controls="([^"]+)"/)![1];
  assert.match(panel, new RegExp(`^<div id="${controls}" class="acct-delete-panel" role="group" aria-labelledby="([^"]+)" tabindex="-1" hidden=""`));
  const label = panel.match(/aria-labelledby="([^"]+)"/)![1];
  assert.match(html, new RegExp(`<p id="${label}">Delete your account\\? Your orders stay with us\\.</p>`));
  assert.match(tag(html, 'account-delete-confirm'), /class="btn secondary acct-delete-confirm"/);
  assert.match(tag(html, 'account-delete-cancel'), /^<button type="button" class="btn secondary"/);
  // focus: into the panel when it opens, back to the link on «لأ، رجوع» (and Escape); no browser dialog
  const src = read('components/account.tsx');
  assert.match(src, /useEffect\(\(\) => \{ if \(confirmDelete\) deletePanel\.current\?\.focus\(\); \}, \[confirmDelete\]\);/);
  assert.match(src, /const cancelDelete = \(\) => \{ setConfirmDelete\(false\); deleteOpen\.current\?\.focus\(\); \};/);
  assert.match(src, /onClick=\{cancelDelete\} data-testid="account-delete-cancel"/);
  assert.match(src, /if \(e\.key === 'Escape'\) cancelDelete\(\);/);
  assert.doesNotMatch(src, /window\.confirm|confirm\(/);
});

test('signed in, with orders (EN): one card per order, newest first, with code, Cairo date, track status word, total and the signed link', () => {
  const html = render('en', ORDERS);
  assert.equal(count(html, 'account-order'), 3);
  assert.equal(count(html, 'account-orders-empty'), 0);
  assert.deepEqual([...html.matchAll(/data-testid="account-order-code">([^<]+)</g)].map((m) => m[1]), ORDERS.map((o) => o.code));
  assert.deepEqual([...html.matchAll(/data-status="([A-Z]+)" data-testid="account-order-status">([^<]+)</g)].map((m) => [m[1], m[2]]), [['DELIVERED', 'Delivered'], ['NEW', 'Placed'], ['CANCELLED', 'This order was cancelled']]);
  for (const o of ORDERS) {
    assert.ok(html.includes(`<time class="acct-muted" dateTime="${o.at}">${cairoTime(o.at, 'en')}</time>`), `Cairo date for ${o.code}`);
    assert.ok(html.includes(`<p class="acct-order-total">Total <strong>${o.total}</strong></p>`));
  }
  const links = [...html.matchAll(/<a class="acct-order-track" href="([^"]+)" aria-describedby="([^"]+)" data-testid="account-order-track">Track order<\/a>/g)];
  assert.deepEqual(links.map((m) => m[1].replaceAll('&amp;', '&')), ORDERS.map((o) => o.track));
  for (const m of links) assert.match(html, new RegExp(`<bdi dir="ltr" class="acct-order-code" id="${m[2]}"`), 'each link is described by its order code');
  assert.match(html, /<h1>My account<\/h1><button[^>]*data-testid="account-logout">Log out<\/button>/);
  assert.match(html, />Signed in as<\/p>/);
  assert.match(html, />My orders<\/h2>/);
  assert.match(html, />Delivery details<\/h2><p class="acct-muted">We fill them in for your next order, so you don&#x27;t type them again\.<\/p>/);
  assert.equal(text(html, 'account-save'), 'Save');
  assert.equal(text(html, 'account-delete-open'), 'Delete my account');
  assert.match(html, /We&#x27;ll ask you to confirm first\./);
  assert.equal(text(html, 'account-delete-confirm'), 'Delete account');
  assert.equal(text(html, 'account-delete-cancel'), 'No, go back');
  assert.equal(text(html, 'account-orders-empty'), '');
});

test('status chip words are «تابع طلبك»’s own', () => {
  for (const k of ['NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED'] as const) {
    assert.equal(orderStatusWord(k, 'ar'), STEP_WORDS[k][0]);
    assert.equal(orderStatusWord(k, 'en'), STEP_WORDS[k][1]);
  }
  assert.equal(orderStatusWord('CANCELLED', 'ar'), 'الطلب ده اتلغى');
  assert.deepEqual([orderStatusWord('NEW', 'ar'), orderStatusWord('SHIPPED', 'ar'), orderStatusWord('DELIVERED', 'ar')], ['اتسجّل', 'اتشحن', 'اتسلّم']);
  assert.match(read('components/track.tsx'), /\{CANCELLED_WORDS\[L\]\} \{data\.cancelledAt/, 'the track page shows the same cancelled words');
});

test('same data logic as R6: the same five profile fields, the same calls, the same delete', () => {
  const html = render('ar');
  const form = html.slice(html.indexOf('data-testid="profile-form"'), html.indexOf('</form>'));
  assert.deepEqual([...form.matchAll(/ name="([^"]+)"/g)].map((m) => m[1]), ['name', 'phone', 'governorate', 'area', 'address']);
  assert.equal([...html.matchAll(/ name="/g)].length, 5, 'no other named control on the panel');
  assert.match(form, /<select id="[^"]+" name="governorate"><option value="">اختار<\/option><option value="cairo">القاهرة<\/option><option value="giza" selected="">الجيزة<\/option>/);
  const src = read('components/account.tsx');
  assert.match(src, /await post\('\/api\/customer\/profile', Object\.fromEntries\(new FormData\(e\.currentTarget\)\.entries\(\)\)\);/);
  assert.match(src, /const out = async \(url: string\) => \{ await post\(url, \{\}\); window\.location\.assign\(`\/\$\{locale\}`\); \};/);
  assert.match(src, /onClick=\{\(\) => out\('\/api\/customer\/logout'\)\} data-testid="account-logout"/);
  assert.match(src, /onClick=\{\(\) => out\('\/api\/customer\/delete'\)\} data-testid="account-delete-confirm"/);
});

test('the page: newest-first orders with the signed track link and server-formatted total; signed-out page as before', () => {
  const page = read('app/(site)/[locale]/account/page.tsx');
  assert.match(page, /if \(!content\.store\.accounts\) notFound\(\);/);
  assert.match(page, /\(await customerOrders\(customer\.id\)\)\.map\(\(o\) => \(\{\n\s+id: String\(o\.id\), code: o\.code, at: o\.createdAt, status: o\.status, total: egp\(o\.totalEgp, locale\), track: trackPath\(locale, o\.code\),\n\s+\}\)\)/);
  assert.match(read('lib/customer-server.ts'), /sort: '-createdAt'/, 'newest first');
  assert.match(page, /<section className="v2-section store-page account-page acct-page" data-testid="account-page">/);
  // only the card's fields leave the server (no address, mobile, e-mail or items of the orders)
  assert.doesNotMatch(page, /trackView|TrackResult|o\.phone|o\.address|o\.email/);
  // signed out: unchanged R6 markup
  assert.match(page, /<section className="v2-section store-page account-page" data-testid="account-page">\n\s+<h1>\{tx\('ادخل لحسابك', 'Sign in'\)\}<\/h1>/);
  assert.match(page, /<CustomerLogin locale=\{locale\} google=\{!!googleConfig\(\)\} next=\{q\.next === 'checkout' \? 'checkout' : 'account'\} \/>/);
});

test('scoped CSS: .acct* selectors only, tokens (no new hex), the specified sizes', () => {
  const css = r8Block('account').replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...css.matchAll(/(^|\})\s*([^{}]+)\{/g)].flatMap((m) => m[2].split(/,(?![^()]*\))/).map((s) => s.trim()));
  assert.ok(selectors.length > 20);
  for (const s of selectors) assert.match(s, /^\.acct[a-z-]*\b/, `unscoped selector: ${s}`);
  assert.doesNotMatch(css, /\.account-|\.store-page|\.booking-form\s*\{|\.btn\s*\{/, 'no shared class is restyled on its own');
  assert.deepEqual([...new Set(css.match(/#[0-9a-fA-F]{3,8}\b/g))].sort(), ['#8597ab', '#fff'], 'only #fff and the existing field line');
  const rule = (sel: string) => css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';
  assert.match(rule('.acct-card'), /border: 1px solid var\(--v2-hairline\); border-radius: 18px;/);
  assert.match(rule('.acct-card'), /background: var\(--v2-card\)/);
  assert.match(rule('.acct-avatar'), /inline-size: 54px; block-size: 54px;.*border: 1px solid var\(--v2-navy\); border-radius: 50%; background: var\(--v2-ice\);/);
  assert.match(rule('.acct-email'), /font-size: 18px; font-weight: 600;.*overflow-wrap: anywhere;/);
  assert.doesNotMatch(rule('.acct-email') + rule('.acct-who'), /overflow: hidden|text-overflow|white-space: nowrap/, 'the e-mail is never cut');
  assert.match(rule('.acct-empty'), /border: 1px dashed/);
  // R8.1: the delivery fields use the shared .booking-field rule; the account block keeps no copy of it
  assert.doesNotMatch(css, /\.acct-form \.booking-field/);
  const v2all = readFileSync(new URL('../src/app/(site)/v2.css', import.meta.url), 'utf8');
  assert.match(v2all, /\.booking-field :is\(input:not\(\[type='checkbox'\], \[type='radio'\], \[type='hidden'\], \[type='range'\], \[type='file'\]\), select, textarea\) \{ box-sizing: border-box; inline-size: 100%; min-height: 48px; padding: 10px 14px; border: 1px solid #8597ab; border-radius: 12px;/);
  assert.match(rule('.acct-delete'), /border-block-start: 1px solid var\(--v2-hairline\)/);
  assert.match(rule('.acct-delete-open'), /color: var\(--c-err\);.*text-decoration: underline;/);
  assert.match(rule('.acct-delete-panel[hidden]'), /display: none;/);
  assert.match(css, /\.acct \.btn\.secondary\.acct-delete-confirm, \.acct \.btn\.secondary\.acct-delete-confirm:hover \{ border-color: var\(--c-err\); color: var\(--c-err\); \}/);
  assert.doesNotMatch(css, /\b(left|right|margin-left|margin-right|padding-left|padding-right)\s*:/, 'logical properties only');
  assert.match(read('app/(site)/site.css'), /--c-err: #a1001b;/, 'the red is the existing error token');
  assert.match(read('app/(site)/[locale]/layout.tsx'), /import '\.\.\/v2\.css';/, 'the R8 rules ship inside v2.css (no extra stylesheet)');
});
