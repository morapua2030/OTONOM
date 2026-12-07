import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  claimOrderId, claimToken, codeChallenge, codeMatches, cookieValue, googleClaims, maskPhone, pkceChallenge, readChallenge, readSession, sessionToken,
  setCookie, stampStatus, trackPath, trackSteps, trackToken, trackTokenOk, trackView,
} from '../src/lib/customer.ts';

// R6 customer experience: pure parts only (no database, no network). Secrets are synthetic, built at run time.
const ENV = { PAYLOAD_SECRET: 'p'.repeat(40) } as unknown as NodeJS.ProcessEnv;
const OTHER = { PAYLOAD_SECRET: 'q'.repeat(40) } as unknown as NodeJS.ProcessEnv;
const CODE = 'ORD-2026-ABC234';

test('status timestamps: forward stamps once, back clears later steps, leaving CANCELLED clears it', () => {
  const now = '2026-11-29T10:00:00.000Z';
  assert.deepEqual(stampStatus({ status: 'NEW' }, 'CONFIRMED', 'u1', now), { confirmedAt: now, confirmedBy: 'u1' });
  const confirmed = { status: 'CONFIRMED', confirmedAt: 'c' };
  assert.deepEqual(stampStatus(confirmed, 'CONFIRMED', 'u1', now), {}, 'never re-stamped');
  assert.deepEqual(stampStatus({ ...confirmed, shippedAt: 's', deliveredAt: 'd' }, 'CONFIRMED', 'u1', now), { shippedAt: null, shippedBy: null, deliveredAt: null, deliveredBy: null });
  assert.deepEqual(stampStatus({ ...confirmed, shippedAt: 's' }, 'NEW', 'u1', now), { confirmedAt: null, confirmedBy: null, shippedAt: null, shippedBy: null });
  assert.deepEqual(stampStatus(confirmed, 'CANCELLED', 'u2', now), { cancelledAt: now, cancelledBy: 'u2' }, 'cancel keeps the earlier stamps');
  assert.deepEqual(stampStatus({ ...confirmed, status: 'CANCELLED', cancelledAt: 'x' }, 'CONFIRMED', 'u1', now), { cancelledAt: null, cancelledBy: null });
});

test('stepper: done before the current status, current highlighted, delivered all done, cancelled its own state', () => {
  const states = (o: Parameters<typeof trackSteps>[0]) => trackSteps(o).steps.map((s) => s.state).join(',');
  assert.equal(states({ status: 'NEW', createdAt: 'a' }), 'current,todo,todo,todo');
  assert.equal(states({ status: 'SHIPPED', createdAt: 'a', confirmedAt: 'b', shippedAt: 'c' }), 'done,done,current,todo');
  assert.equal(states({ status: 'DELIVERED', createdAt: 'a', confirmedAt: 'b', shippedAt: 'c', deliveredAt: 'd' }), 'done,done,done,done');
  const c = trackSteps({ status: 'CANCELLED', createdAt: 'a', confirmedAt: 'b', cancelledAt: 'x' });
  assert.equal(c.cancelled, true);
  assert.equal(c.cancelledAt, 'x');
  assert.equal(trackSteps({ status: 'SHIPPED', createdAt: 'a', confirmedAt: 'b', shippedAt: 'c' }).steps[2]!.at, 'c');
});

test('track view never carries the address, the full mobile or the e-mail', () => {
  const v = trackView({ code: CODE, status: 'NEW', createdAt: 'a', items: [{ model: '16r', qty: 2, lineEgp: 18000 }], totalEgp: 18000, deliveryEgp: 0, payment: 'cod', governorate: 'giza', phone: '+201012345678', address: '1 Secret St', email: 'x@example.com' } as Parameters<typeof trackView>[0]);
  const json = JSON.stringify(v);
  assert.equal(v.phone, '+2010•••••678');
  assert.equal(/Secret|example\.com|12345/.test(json), false, json);
  assert.equal(maskPhone('01012345678'), '010•••••678');
  assert.equal(maskPhone(''), '•••');
});

test('signed track link: right code only, other secret refused, malformed refused', () => {
  const t = trackToken(CODE, ENV);
  assert.equal(trackTokenOk(CODE, t, ENV), true);
  assert.equal(trackTokenOk('ORD-2026-ABC235', t, ENV), false);
  assert.equal(trackTokenOk(CODE, t, OTHER), false, 'rotating the secret revokes every link');
  assert.equal(trackTokenOk(CODE, `${t.slice(0, -1)}A`, ENV) && t.endsWith('A'), false);
  assert.equal(trackTokenOk(CODE, 'short', ENV), false);
  assert.equal(trackTokenOk('not-a-code', t, ENV), false);
  assert.equal(trackPath('ar', CODE, ENV), `/ar/track?c=${CODE}&t=${t}`);
});

test('claim token: short-lived, signed, and not usable as a session or track link', () => {
  const now = 1_800_000_000_000;
  const c = claimToken(42, now, ENV);
  assert.equal(claimOrderId(c, now + 1000, ENV), '42');
  assert.equal(claimOrderId(c, now + 61 * 60_000, ENV), null, 'expires after an hour');
  assert.equal(claimOrderId(c, now, OTHER), null);
  assert.equal(readSession(c, now, ENV), null);
});

test('e-mail code: hashed in a signed challenge, right code only, expires after 10 minutes', () => {
  const now = 1_800_000_000_000;
  const token = codeChallenge('a@example.com', '123456', undefined, now, ENV);
  assert.equal(token.includes('123456'), false, 'the code itself is never in the cookie');
  const ch = readChallenge(token, now + 1000, ENV)!;
  assert.equal(ch.e, 'a@example.com');
  assert.equal(codeMatches(ch, '123456', ENV), true);
  assert.equal(codeMatches(ch, '123457', ENV), false);
  assert.equal(codeMatches(ch, '12345', ENV), false);
  assert.equal(codeMatches({ ...ch, e: 'b@example.com' }, '123456', ENV), false, 'bound to the e-mail');
  assert.equal(readChallenge(token, now + 11 * 60_000, ENV), null);
  assert.equal(readChallenge(token, now, OTHER), null);
});

test('customer session: signed with its own label, rotated on every login, never a staff cookie', () => {
  const now = 1_800_000_000_000;
  const a = sessionToken(7, 0, now, ENV);
  const b = sessionToken(7, 0, now, ENV);
  assert.notEqual(a, b, 'a fresh token on every login');
  assert.deepEqual({ ...readSession(a, now, ENV), exp: 0 }, { id: '7', v: 0, r: (readSession(a, now, ENV) as unknown as { r: string }).r, exp: 0 });
  assert.equal(readSession(a, now + 91 * 86_400_000, ENV), null);
  assert.equal(readSession(a, now, OTHER), null);
  assert.equal(readSession(trackToken(CODE, ENV), now, ENV), null);
  assert.equal(readSession('eyJhbGciOiJIUzI1NiJ9.e30.x', now, ENV), null, 'a JWT-like staff token is refused');
  // the customer cookie is a different cookie from Payload's staff cookie
  assert.equal(cookieValue('payload-token=abc; otn_c=xyz', 'otn_c'), 'xyz');
  assert.equal(cookieValue('payload-token=abc', 'otn_c'), null);
  assert.match(setCookie('otn_c', 'v', 60, true), /^otn_c=v; Path=\/; Max-Age=60; HttpOnly; SameSite=Lax; Secure$/);
  assert.doesNotMatch(setCookie('otn_c', 'v', 60, false), /Secure/);
});

const jwt = (claims: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
test('Google ID token: issuer, audience, expiry, nonce and verified e-mail are all required', () => {
  const now = 1_800_000_000_000;
  const id = 'x.apps.googleusercontent.com';
  const good = { iss: 'https://accounts.google.com', aud: id, exp: now / 1000 + 600, iat: now / 1000, nonce: 'n1', sub: '1234', email: 'A@Example.com', email_verified: true, name: 'Test' };
  assert.deepEqual(googleClaims(jwt(good), id, 'n1', now), { sub: '1234', email: 'a@example.com', name: 'Test' });
  for (const bad of [{ iss: 'https://evil.example' }, { aud: 'other.apps.googleusercontent.com' }, { exp: now / 1000 - 1 }, { nonce: 'n2' }, { email_verified: false }, { email: 'not-an-email' }, { sub: '' }]) {
    assert.equal(googleClaims(jwt({ ...good, ...bad }), id, 'n1', now), null, JSON.stringify(bad));
  }
  assert.equal(googleClaims('garbage', id, 'n1', now), null);
  // RFC 7636 appendix B example
  assert.equal(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});
