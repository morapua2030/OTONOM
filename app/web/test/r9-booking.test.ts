// R9 (owner UX test 2026-12-01): B2 one booking rule, B3 the package chosen once on Contact, D4 the support page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bookVisitHref, bookVisitLabel, choosePackageLabel, startProjectHref, supportMessage, whatsappHref, whatsappLabel } from '../src/lib/contact.ts';
import { INNER } from '../src/lib/site-copy-inner.ts';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fn = (source: string, name: string) => {
  const start = source.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, name);
  const next = source.indexOf('\nexport ', start + 1);
  return source.slice(start, next < 0 ? undefined : next);
};

test('B2: booking links go to Contact (a package preselects it); unknown packages are dropped', () => {
  assert.equal(bookVisitHref('ar'), '/ar/contact');
  assert.equal(bookVisitHref('en', 'plus'), '/en/contact?package=plus');
  assert.equal(bookVisitHref('ar', 'nope' as never), '/ar/contact');
  assert.equal(startProjectHref('en'), '/en/start-project');
  assert.deepEqual([bookVisitLabel('ar'), bookVisitLabel('en')], ['احجز زيارة', 'Book a visit']);
  assert.deepEqual([choosePackageLabel('ar'), choosePackageLabel('en')], ['اختار الباقة دي', 'Choose this package']);
  assert.deepEqual([whatsappLabel('ar'), whatsappLabel('en')], ['واتساب', 'WhatsApp']);
});

test('B2: the «جاهز نبدأ؟» band takes a kind: smart → Contact, project → /start-project, both with a «واتساب» link', () => {
  const band = fn(read('components/v3.tsx'), 'CtaBand');
  assert.match(band, /kind: 'smart' \| 'project'/);
  assert.match(band, /href=\{bookVisitHref\(locale\)\} data-testid="cta-book">\{t\.bookVisit\}/);
  assert.match(band, /href=\{startProjectHref\(locale\)\} data-testid="cta-start">\{t\.svcStart\}/);
  assert.match(band, /href=\{whatsappHref\(message\)\} \{\.\.\.EXTERNAL_LINK\} data-testid="cta-whatsapp">\{whatsappLabel\(locale\)\}/);
  assert.doesNotMatch(band, /whatsappHref\([^)]*\)\)?\}[^>]*>\{t\.bookVisit\}/, '«احجز زيارة» never opens WhatsApp');
  const pages = read('components/v3-pages.tsx');
  for (const [name, kind] of [['ServiceV3', 'project'], ['ServicesIndex', 'project'], ['CompanyV3', 'project'], ['BusinessV3', 'project'], ['ProductV3', 'smart']] as const) {
    assert.match(fn(pages, name), new RegExp(`<CtaBand [^>]*kind="${kind}" />`), name);
  }
  assert.match(read('app/(site)/[locale]/start-project/page.tsx'), /<CtaBand [^>]*kind="smart" \/>/);
});

test('B2: every «احجز زيارة» in the pages this area owns goes to Contact, and WhatsApp links say «واتساب»', () => {
  const pages = read('components/v3-pages.tsx');
  for (const name of ['SmartHomeLanding', 'WorkEmptyV3']) assert.match(fn(pages, name), /href=\{bookVisitHref\(locale\)\}>\{t\.bookVisit\}/, name);
  assert.match(read('components/home-mix.tsx'), /href=\{bookVisitHref\(locale\)\}>\{tx\(locale, 'احجز زيارة', 'Book a visit'\)\}/);
  assert.match(pages, /\{entryStageLabel\(locale, stage\)\}<span className="r9-wa-tag"> · \{whatsappLabel\(locale\)\}<\/span>/);
  assert.match(INNER.ar.svcTalk, /واتساب/);
  assert.match(INNER.en.svcTalk, /WhatsApp/);
});

test('B3: Contact asks for the package once, at the top; the form sends that choice with the same data shape', () => {
  const contact = read('components/ContactBooking.tsx');
  assert.match(contact, /data-testid="contact-package"/);
  assert.match(contact, /data-testid=\{`contact-package-\$\{chip\.id\}`\}/);
  assert.equal(contact.match(/chipGroup\}/g)?.length, 2, 'one package choice per layout');
  assert.match(contact, /<BookingPackageContext\.Provider value=\{picked\}>/);
  assert.ok(contact.indexOf('r9-booking-step') < contact.indexOf('data-testid="option-whatsapp"'), 'the package comes before the two options');
  assert.match(contact, /bookVisitMessage\(locale, choice === 'unsure' \? null : choice\)/, 'the WhatsApp message names the package');
  const form = read('components/BookingForm.tsx');
  assert.match(form, /const picked = useContext\(BookingPackageContext\);/);
  assert.match(form, /const pkg = picked \? \(known\.has\(picked\.pkg\) \? picked\.pkg : ''\) : /, 'on Contact the form sends the package chosen at the top');
  assert.match(form, /\{picked \? \(\n\s+errors\.package \?/, 'no package question inside the form on Contact');
  assert.match(form, /package: pkg,/, 'the payload still carries `package`');
  assert.match(form, /className="booking-field"/, 'R8.1 field style kept');
  assert.match(form, /name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr"/);
  const page = read('app/(site)/[locale]/contact/page.tsx');
  assert.match(page, /smartHomePackage\(requested\)\?\.id \?\? null/, '?package preselect kept');
  assert.match(page, /bookingVisible\(\{ privacyApproved: content\.privacy\.approved, intakeEnabled: content\.intakeEnabled \}\)/, 'the booking gates are unchanged');
});

test('D4: support has one WhatsApp button with the device message, the tips, a returns link, and no booking band', () => {
  assert.equal(supportMessage('ar'), 'أهلًا OTONOM، عندي مشكلة في جهاز. الموديل: … رقم الطلب أو المشروع: …');
  assert.equal(supportMessage('en'), 'Hi OTONOM, I have a problem with a device. Model: … Order or project number: …');
  assert.match(new URL(whatsappHref(supportMessage('ar'))).searchParams.get('text') ?? '', /الموديل/);
  const support = fn(read('components/v3-pages.tsx'), 'SupportV3');
  assert.match(support, /'عندك مشكلة في جهاز أو تركيب؟', 'Problem with a device or installation\?'/);
  assert.match(support, /'كلّم الدعم على واتساب', 'Message support on WhatsApp'/);
  assert.equal(support.match(/className="btn"/g)?.length, 1, 'one primary button');
  assert.match(support, /c\.tips\.map/);
  assert.match(support, /href=\{L\(locale, '\/legal\/returns'\)\} data-testid="support-returns">\{tx\('الاسترجاع والضمان', 'Returns & warranty'\)\}/);
  assert.doesNotMatch(support, /CtaBand|warrantyOff|bookVisit/);
  assert.ok(!Object.values(INNER).some((copy) => JSON.stringify(copy).includes('معطّلة على الموقع') || JSON.stringify(copy).includes('disabled on the website')));
});
