// R8.1 (owner 2026-11-30): one field style for every public form control, and the admin's English step text reads ltr.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the shared field rule covers every input type (with or without a type), select and textarea; one copy only', () => {
  const css = read('app/(site)/v2.css');
  assert.match(css, /^\.booking-field :is\(input:not\(\[type='checkbox'\], \[type='radio'\], \[type='hidden'\], \[type='range'\], \[type='file'\]\), select, textarea\) \{ box-sizing: border-box; inline-size: 100%; min-height: 48px; padding: 10px 14px; border: 1px solid #8597ab; border-radius: 12px; font: inherit; font-size: 17px;/m);
  assert.doesNotMatch(css, /\.booking-field input\[type='text'\]/, 'the old narrow selector is gone');
  assert.doesNotMatch(css, /\.acct-form \.booking-field/, 'the account form keeps no copy');
  assert.match(css, /^\.booking-field select:not\(\[multiple\]\) \{ appearance: none; -webkit-appearance: none; padding-inline-end: 42px;[^}]*background-position: right 14px center;/m);
  assert.match(css, /^html\[dir='rtl'\] \.booking-field select:not\(\[multiple\]\) \{ background-position: left 14px center; \}/m);
  assert.match(css, /^\.booking-field :is\(input, select, textarea\)\[aria-invalid='true'\]/m);
  for (const [file, re] of [['components/store.tsx', /className="booking-field"/], ['components/track.tsx', /className="booking-field"/], ['components/account.tsx', /className="booking-field"/], ['components/BookingForm.tsx', /className="booking-field"/]] as const) assert.match(read(file), re, file);
  assert.match(read('app/(site)/[locale]/layout.tsx'), /import '\.\.\/v2\.css';/, 'loaded on every public page');
});

test('admin: the English step text of sim-routines reads left to right (display only)', () => {
  assert.match(read('collections/SiteContent.ts'), /\{ name: 'textEn', label: false, type: 'text', required: true, maxLength: 200, admin: \{ rtl: false, className: 'otn-ltr-input' \},/);
  assert.match(read('admin-ui/admin-theme.css'), /\.otn-ltr-input input, \.otn-ltr-input textarea \{ direction: ltr; text-align: left; \}/);
});
