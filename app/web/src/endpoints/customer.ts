import { randomBytes } from 'node:crypto';
import type { Endpoint, PayloadRequest } from 'payload';
import type { Customer } from '../payload-types.ts';
import { body, jsonRes, mutationOriginGuard } from '../lib/access.ts';
import { auditRow } from '../lib/audit.ts';
import { cairoDay } from '../lib/metrics.ts';
import { egyptianMobile } from '../lib/leads.ts';
import { customerCodeEmail, sendMail } from '../lib/notify-email.ts';
import { clientIp, rateLimit } from '../lib/ratelimit.ts';
import { previewLocked, SITE_URL, siteUsesHttps } from '../lib/server.ts';
import { GOVERNORATE_VALUES, ORDER_LIMITS } from '../lib/store.ts';
import {
  claimOrderId, CODE_COOKIE, CODE_MAX_ATTEMPTS, CODE_TTL_MS, codeChallenge, codeMatches, cookieValue, CUSTOMER_COOKIE, emailOk,
  GOOGLE_AUTH, GOOGLE_COOKIE, GOOGLE_TOKEN, googleClaims, googleConfig, newLoginCode, normEmail, ORDER_CODE_RE, pkceChallenge,
  readChallenge, readSession, sealed, SESSION_DAYS, sessionToken, setCookie, trackTokenOk, trackView, unseal,
} from '../lib/customer.ts';
import { storeState } from './store.ts';
import { ORDER_PUBLIC_SELECT } from '../lib/public-select.ts';

const noStore = { 'cache-control': 'no-store' };
export const TRACK_IP_LIMIT = 30;
export const TRACK_CODE_LIMIT = 10;
export const CODE_IP_LIMIT = 10;
export const CODE_EMAIL_LIMIT = 5;
/** Resend's free plan sends 100 e-mails a day; customer e-mails stop at 90 (team alerts count too). */
export const EMAIL_DAY_BUDGET = 90;
const locOf = (v: unknown): 'ar' | 'en' => (v === 'en' ? 'en' : 'ar');
const limited = (retryAfterSec: number) => Response.json({ code: 'RATE_LIMITED', retryAfterSec }, { status: 429, headers: { 'retry-after': String(retryAfterSec), ...noStore } });
const clearCookie = (name: string) => setCookie(name, '', 0, siteUsesHttps());
const withCookies = (res: Response, cookies: string[]) => { for (const c of cookies) res.headers.append('set-cookie', c); return res; };

/** Counts e-mails per Cairo day. Team alerts always go (and count); a customer e-mail is skipped above the budget. */
export async function emailBudget(kind: 'alert' | 'customer', n = 1): Promise<boolean> {
  let ok = true;
  for (let i = 0; i < n; i++) ok = (await rateLimit(`email-day:${cairoDay()}`, kind === 'alert' ? 1_000_000 : EMAIL_DAY_BUDGET, 26 * 3600_000).catch(() => ({ allowed: false }))).allowed && ok;
  if (!ok && kind === 'customer') console.warn('[notify] customer e-mail skipped: daily e-mail budget reached');
  return ok;
}

/** The signed-in customer from the otn_c cookie (never a staff session; Payload never reads this cookie). */
export async function currentCustomer(req: PayloadRequest): Promise<Customer | null> {
  const s = readSession(cookieValue(req.headers.get('cookie'), CUSTOMER_COOKIE));
  if (!s) return null;
  const c = await req.payload.findByID({ collection: 'customers', id: s.id, overrideAccess: true, depth: 0, req }).catch(() => null);
  return c && (c.sessionVersion ?? 0) === s.v ? c : null;
}

async function linkOrder(req: PayloadRequest, orderId: string, customerId: number) {
  const o = await req.payload.findByID({ collection: 'orders', id: orderId, select: { customer: true }, overrideAccess: true, depth: 0, req }).catch(() => null);
  if (!o || o.customer) return false;
  await req.payload.update({ collection: 'orders', id: orderId, data: { customer: customerId }, overrideAccess: true, req, context: { system: true } });
  await auditRow(req, 'order.claimed', 'order', orderId, undefined, { customer: String(customerId) });
  return true;
}

/** Signs the customer in: a fresh session token (rotated on every login) and, when present, the thank-you claim. */
async function signIn(req: PayloadRequest, c: Customer, claim: unknown) {
  await req.payload.update({ collection: 'customers', id: c.id, data: { lastLoginAt: new Date().toISOString() }, overrideAccess: true, req, context: { system: true } });
  const orderId = claimOrderId(claim);
  if (orderId) await linkOrder(req, orderId, c.id).catch(() => false);
  return setCookie(CUSTOMER_COOKIE, sessionToken(c.id, c.sessionVersion ?? 0), SESSION_DAYS * 86_400, siteUsesHttps());
}

async function findOrCreate(req: PayloadRequest, email: string, method: 'email' | 'google', extra: { name?: string; googleSub?: string } = {}) {
  const found = await req.payload.find({ collection: 'customers', where: { email: { equals: email } }, overrideAccess: true, depth: 0, limit: 1, req });
  const c = found.docs[0];
  if (c) {
    if (extra.googleSub && !c.googleSub) return req.payload.update({ collection: 'customers', id: c.id, data: { googleSub: extra.googleSub }, overrideAccess: true, req, context: { system: true } });
    return c;
  }
  const created = await req.payload.create({ collection: 'customers', data: { email, loginMethod: method, name: extra.name || undefined, googleSub: extra.googleSub, sessionVersion: 0 }, overrideAccess: true, req, context: { system: true } });
  await auditRow(req, 'customer.created', 'customer', created.id, undefined, { method });
  return created;
}

/** The Google redirect URI: this deployment's own HTTPS origin when it is the site or this deployment, else the site. */
export function googleRedirectUri(host: string | null, env: NodeJS.ProcessEnv = process.env): string {
  const own = [new URL(SITE_URL).host, env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean);
  const origin = host && own.includes(host) && siteUsesHttps(env) ? `https://${host}` : SITE_URL;
  return `${origin}/api/customer/google/callback`;
}

async function accountsOpen(req: PayloadRequest) {
  if (previewLocked()) return false;
  return (await storeState(req)).accounts;
}

export const customerEndpoints: Endpoint[] = [
  // ---------------- «تابع طلبك»: by code + mobile, or by the signed link; one neutral answer for any miss ----------------
  {
    path: '/track',
    method: 'post',
    handler: async (req) => {
      if (previewLocked() || !(await storeState(req)).visible) return jsonRes(404, { code: 'STORE_CLOSED' });
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      if (Number(req.headers.get('content-length') ?? '0') > 1024) return jsonRes(413, { code: 'TOO_LARGE' });
      const ip = await rateLimit(`track-ip:${clientIp(req.headers)}`, TRACK_IP_LIMIT, 60 * 60_000);
      if (!ip.allowed) return limited(ip.retryAfterSec);
      const b = await body(req);
      const code = String(b.code ?? b.c ?? '').trim().toUpperCase();
      if (!ORDER_CODE_RE.test(code)) return jsonRes(404, { code: 'NOT_FOUND' });
      const pc = await rateLimit(`track-code:${code}`, TRACK_CODE_LIMIT, 60 * 60_000);
      if (!pc.allowed) return limited(pc.retryAfterSec);
      // R10 (A2): only the order's own public fields are read (never the price list, type, contractor or discount state)
      const found = await req.payload.find({ collection: 'orders', where: { code: { equals: code } }, select: ORDER_PUBLIC_SELECT, overrideAccess: true, depth: 0, limit: 1, req });
      const o = found.docs[0];
      const byLink = b.t !== undefined && trackTokenOk(code, b.t);
      const byPhone = !byLink && !!o && egyptianMobile(b.phone) === o.phone;
      if (!o || !(byLink || byPhone)) return jsonRes(404, { code: 'NOT_FOUND' });
      return jsonRes(200, trackView(o));
    },
  },
  // ---------------- Accounts: e-mail code (same answer whether or not the e-mail has an account) ----------------
  {
    path: '/customer/code',
    method: 'post',
    handler: async (req) => {
      if (!(await accountsOpen(req))) return jsonRes(404, { code: 'ACCOUNTS_CLOSED' });
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      if (Number(req.headers.get('content-length') ?? '0') > 2048) return jsonRes(413, { code: 'TOO_LARGE' });
      const ip = await rateLimit(`ccode-ip:${clientIp(req.headers)}`, CODE_IP_LIMIT, 60 * 60_000);
      if (!ip.allowed) return limited(ip.retryAfterSec);
      const b = await body(req);
      const email = normEmail(b.email);
      if (!emailOk(email)) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: { email: 'INVALID' } });
      const per = await rateLimit(`ccode-email:${email}`, CODE_EMAIL_LIMIT, 60 * 60_000);
      if (!per.allowed) return limited(per.retryAfterSec);
      const code = newLoginCode();
      const claim = typeof b.claim === 'string' && claimOrderId(b.claim) ? b.claim : undefined;
      if (await emailBudget('customer')) {
        await sendMail({ to: email, idempotencyKey: `otonom-ccode-${randomBytes(8).toString('hex')}`, ...customerCodeEmail(code, locOf(b.locale)) }, email).catch(() => undefined);
      }
      const res = jsonRes(200, { ok: true });
      return withCookies(res, [setCookie(CODE_COOKIE, codeChallenge(email, code, claim), CODE_TTL_MS / 1000, siteUsesHttps(), '/api/customer')]);
    },
  },
  {
    path: '/customer/verify',
    method: 'post',
    handler: async (req) => {
      if (!(await accountsOpen(req))) return jsonRes(404, { code: 'ACCOUNTS_CLOSED' });
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      const ch = readChallenge(cookieValue(req.headers.get('cookie'), CODE_COOKIE));
      if (!ch) return jsonRes(422, { code: 'CODE_EXPIRED' });
      const tries = await rateLimit(`ccode-try:${ch.n}`, CODE_MAX_ATTEMPTS, CODE_TTL_MS);
      if (!tries.allowed) return jsonRes(422, { code: 'CODE_EXPIRED' });
      const b = await body(req);
      if (!codeMatches(ch, String(b.code ?? '').trim())) return jsonRes(422, { code: 'WRONG_CODE' });
      const once = await rateLimit(`ccode-used:${ch.n}`, 1, CODE_TTL_MS);
      if (!once.allowed) return jsonRes(422, { code: 'CODE_EXPIRED' });
      const c = await findOrCreate(req, ch.e, 'email');
      const session = await signIn(req, c, ch.claim ?? b.claim);
      return withCookies(jsonRes(200, { ok: true }), [session, setCookie(CODE_COOKIE, '', 0, siteUsesHttps(), '/api/customer')]);
    },
  },
  // ---------------- Accounts: Google (OIDC code flow + PKCE + state + nonce); hidden when the env is missing ----------------
  {
    path: '/customer/google/start',
    method: 'get',
    handler: async (req) => {
      const g = googleConfig();
      if (!g || !(await accountsOpen(req))) return jsonRes(404, { code: 'ACCOUNTS_CLOSED' });
      const q = new URL(req.url ?? '', SITE_URL).searchParams;
      const r = () => randomBytes(24).toString('base64url');
      const st = { s: r(), n: r(), v: r(), l: locOf(q.get('locale')), next: q.get('next') === 'checkout' ? 'checkout' : 'account', claim: claimOrderId(q.get('claim')) ? q.get('claim') : undefined, exp: Date.now() + 10 * 60_000 };
      const redirectUri = googleRedirectUri(req.headers.get('host'));
      const to = new URL(GOOGLE_AUTH);
      for (const [k, v] of Object.entries({ client_id: g.id, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state: st.s, nonce: st.n, code_challenge: pkceChallenge(st.v), code_challenge_method: 'S256', prompt: 'select_account' })) to.searchParams.set(k, v);
      return withCookies(new Response(null, { status: 302, headers: { location: to.toString(), ...noStore } }), [setCookie(GOOGLE_COOKIE, sealed('google', st), 600, siteUsesHttps(), '/api/customer/google')]);
    },
  },
  {
    path: '/customer/google/callback',
    method: 'get',
    handler: async (req) => {
      const g = googleConfig();
      const st = unseal<{ s: string; n: string; v: string; l: 'ar' | 'en'; next: string; claim?: string }>('google', cookieValue(req.headers.get('cookie'), GOOGLE_COOKIE));
      const back = (path: string) => withCookies(new Response(null, { status: 302, headers: { location: path, ...noStore } }), [setCookie(GOOGLE_COOKIE, '', 0, siteUsesHttps(), '/api/customer/google')]);
      const l = st?.l ?? 'ar';
      if (!g || !st || !(await accountsOpen(req))) return back(`/${l}/account?e=google`);
      const q = new URL(req.url ?? '', SITE_URL).searchParams;
      if (q.get('state') !== st.s || !q.get('code')) return back(`/${l}/account?e=google`);
      const res = await fetch(GOOGLE_TOKEN, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: q.get('code')!, client_id: g.id, client_secret: g.secret, redirect_uri: googleRedirectUri(req.headers.get('host')), grant_type: 'authorization_code', code_verifier: st.v }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const tok = res?.ok ? ((await res.json().catch(() => null)) as { id_token?: unknown } | null) : null;
      const claims = googleClaims(tok?.id_token, g.id, st.n);
      if (!claims) return back(`/${l}/account?e=google`);
      const bySub = await req.payload.find({ collection: 'customers', where: { googleSub: { equals: claims.sub } }, overrideAccess: true, depth: 0, limit: 1, req });
      const c = bySub.docs[0] ?? (await findOrCreate(req, claims.email, 'google', { name: claims.name, googleSub: claims.sub }));
      const session = await signIn(req, c, st.claim);
      return withCookies(back(st.next === 'checkout' ? `/${l}/checkout` : `/${l}/account`), [session]);
    },
  },
  // ---------------- Accounts: the signed-in customer's own actions ----------------
  {
    path: '/customer/claim',
    method: 'post',
    handler: async (req) => {
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      const c = await currentCustomer(req);
      if (!c) return jsonRes(401, { code: 'SIGNED_OUT' });
      const orderId = claimOrderId((await body(req)).claim);
      if (!orderId) return jsonRes(422, { code: 'CLAIM_EXPIRED' });
      return jsonRes(200, { linked: await linkOrder(req, orderId, c.id) });
    },
  },
  {
    path: '/customer/profile',
    method: 'post',
    handler: async (req) => {
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      const c = await currentCustomer(req);
      if (!c) return jsonRes(401, { code: 'SIGNED_OUT' });
      const b = await body(req);
      const t = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const phoneRaw = t(b.phone, 20);
      const phone = phoneRaw ? egyptianMobile(phoneRaw) : null;
      const governorate = t(b.governorate, 40);
      const errors: Record<string, string> = {};
      if (phoneRaw && !phone) errors.phone = 'EGYPTIAN_MOBILE';
      if (governorate && !(GOVERNORATE_VALUES as readonly string[]).includes(governorate)) errors.governorate = 'INVALID';
      if (Object.keys(errors).length) return jsonRes(422, { code: 'VALIDATION_FAILED', fieldErrors: errors });
      await req.payload.update({
        collection: 'customers', id: c.id, overrideAccess: true, req, context: { system: true },
        data: { name: t(b.name, ORDER_LIMITS.name) || null, phone, governorate: governorate || null, area: t(b.area, ORDER_LIMITS.area) || null, address: t(b.address, ORDER_LIMITS.address) || null },
      });
      return jsonRes(200, { ok: true });
    },
  },
  {
    path: '/customer/logout',
    method: 'post',
    handler: async (req) => {
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      const c = await currentCustomer(req);
      // ends every session of this customer (the version is in each signed cookie)
      if (c) await req.payload.update({ collection: 'customers', id: c.id, data: { sessionVersion: (c.sessionVersion ?? 0) + 1 }, overrideAccess: true, req, context: { system: true } });
      return withCookies(jsonRes(200, { ok: true }), [clearCookie(CUSTOMER_COOKIE)]);
    },
  },
  {
    path: '/customer/delete',
    method: 'post',
    handler: async (req) => {
      const csrf = mutationOriginGuard(req);
      if (csrf) return csrf;
      const c = await currentCustomer(req);
      if (!c) return jsonRes(401, { code: 'SIGNED_OUT' });
      // the orders stay for the business, unlinked; the customer record goes
      const mine = await req.payload.find({ collection: 'orders', where: { customer: { equals: c.id } }, select: { customer: true }, overrideAccess: true, depth: 0, limit: 500, pagination: false, req });
      for (const o of mine.docs) await req.payload.update({ collection: 'orders', id: o.id, data: { customer: null }, overrideAccess: true, req, context: { system: true } });
      await req.payload.delete({ collection: 'customers', id: c.id, overrideAccess: true, req, context: { system: true } });
      return withCookies(jsonRes(200, { ok: true }), [clearCookie(CUSTOMER_COOKIE)]);
    },
  },
];

