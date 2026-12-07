/**
 * R6 customer experience (owner 2026-11-29), the pure server-side parts: signed track links, masking, the order
 * progress steps, the status timestamps, e-mail login codes, the customer session cookie and the Google ID token
 * checks. Customers are completely separate from staff: their own cookie (`otn_c`), never read by Payload or /admin.
 * Every signature uses one customer secret (OTONOM_CUSTOMER_SECRET, else derived from PAYLOAD_SECRET), each with its
 * own label; rotating it revokes every track link, claim, code and session at once.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { payloadSecret } from './server.ts';

export const CUSTOMER_COOKIE = 'otn_c';
export const CODE_COOKIE = 'otn_cc';
export const GOOGLE_COOKIE = 'otn_g';
export const SESSION_DAYS = 90;
export const CODE_TTL_MS = 10 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;
export const CLAIM_TTL_MS = 60 * 60_000;

export function customerSecret(env: NodeJS.ProcessEnv = process.env): string {
  const own = env.OTONOM_CUSTOMER_SECRET?.trim();
  if (own && own.length >= 32) return own;
  // the running app reads Payload's own secret (env on Vercel, the local secrets file elsewhere)
  const base = env === process.env ? payloadSecret() : env.PAYLOAD_SECRET?.trim();
  if (!base) throw new Error('PAYLOAD_SECRET is required');
  return createHmac('sha256', base).update('otonom-customer-v1').digest('hex');
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s: string) => Buffer.from(s, 'base64url').toString('utf8');
export function sign(label: string, value: string, env: NodeJS.ProcessEnv = process.env): string {
  return createHmac('sha256', customerSecret(env)).update(`${label}:${value}`).digest('base64url');
}
export function signatureOk(label: string, value: string, sig: unknown, env: NodeJS.ProcessEnv = process.env): boolean {
  if (typeof sig !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sig)) return false;
  const a = Buffer.from(sign(label, value, env));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A signed value: base64url(JSON) + '.' + signature. Null when the signature, shape or expiry is wrong. */
export function sealed(label: string, data: Record<string, unknown>, env: NodeJS.ProcessEnv = process.env): string {
  const v = b64(JSON.stringify(data));
  return `${v}.${sign(label, v, env)}`;
}
export function unseal<T extends Record<string, unknown>>(label: string, token: unknown, now = Date.now(), env: NodeJS.ProcessEnv = process.env): T | null {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [v, s, extra] = token.split('.');
  if (!v || !s || extra !== undefined || !signatureOk(label, v, s, env)) return null;
  try {
    const data = JSON.parse(unb64(v)) as T & { exp?: unknown };
    if (typeof data !== 'object' || !data) return null;
    if (typeof data.exp === 'number' && data.exp < now) return null;
    return data;
  } catch {
    return null;
  }
}

// ---- Track links ---------------------------------------------------------------------------------------------------
export const ORDER_CODE_RE = /^ORD-\d{4}-[A-Z0-9]{6}$/;
export const trackToken = (code: string, env: NodeJS.ProcessEnv = process.env) => sign('track', code, env);
export const trackTokenOk = (code: unknown, t: unknown, env: NodeJS.ProcessEnv = process.env) => typeof code === 'string' && ORDER_CODE_RE.test(code) && signatureOk('track', code, t, env);
export const trackPath = (locale: string, code: string, env: NodeJS.ProcessEnv = process.env) => `/${locale}/track?c=${encodeURIComponent(code)}&t=${trackToken(code, env)}`;

/** The thank-you page's claim: lets this browser link the order it just placed to the account made right after. */
export const claimToken = (orderId: string | number, now = Date.now(), env: NodeJS.ProcessEnv = process.env) => sealed('claim', { o: String(orderId), exp: now + CLAIM_TTL_MS }, env);
export const claimOrderId = (token: unknown, now = Date.now(), env: NodeJS.ProcessEnv = process.env) => unseal<{ o: string }>('claim', token, now, env)?.o ?? null;

// ---- Masking (the track page never shows the full mobile, the address or the e-mail) -------------------------------
export function maskPhone(e164: unknown): string {
  const s = typeof e164 === 'string' ? e164.trim() : '';
  if (s.length < 7) return '•••';
  return `${s.slice(0, s.startsWith('+') ? 5 : 3)}${'•'.repeat(Math.max(3, s.length - (s.startsWith('+') ? 8 : 6)))}${s.slice(-3)}`;
}

// ---- Order progress --------------------------------------------------------------------------------------------------
export const STEP_KEYS = ['NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED'] as const;
export type StepKey = (typeof STEP_KEYS)[number];
export type Step = { key: StepKey; state: 'done' | 'current' | 'todo'; at: string | null };
type Stamped = { status?: string | null; createdAt?: string | null; confirmedAt?: string | null; shippedAt?: string | null; deliveredAt?: string | null; cancelledAt?: string | null };
const AT: Record<StepKey, keyof Stamped> = { NEW: 'createdAt', CONFIRMED: 'confirmedAt', SHIPPED: 'shippedAt', DELIVERED: 'deliveredAt' };

/** The stepper: done steps before the current status, the current one, the rest to do; cancelled is its own state. */
export function trackSteps(o: Stamped): { cancelled: boolean; cancelledAt: string | null; steps: Step[] } {
  const cancelled = o.status === 'CANCELLED';
  const at = STEP_KEYS.indexOf((o.status ?? 'NEW') as StepKey);
  const steps = STEP_KEYS.map((key, i) => ({
    key,
    state: cancelled ? (o[AT[key]] ? 'done' : 'todo') : i < at ? 'done' : i === at ? (key === 'DELIVERED' ? 'done' : 'current') : 'todo',
    at: (o[AT[key]] as string | null | undefined) ?? null,
  })) as Step[];
  return { cancelled, cancelledAt: o.cancelledAt ?? null, steps };
}

type TrackLine = { kind?: string | null; model?: string | null; packageId?: string | null; qty: number; lineEgp: number };
/**
 * What «تابع طلبك» shows: progress, the order's own lines (a controller or a package, qty, line total), an approved
 * discount, the total, payment and governorate. Never the address, full mobile or e-mail, and never a unit price, a
 * price list or the order's type (R10 D7).
 */
export function trackView(o: Stamped & { code: string; items?: ReadonlyArray<TrackLine> | null; totalEgp: number; deliveryEgp: number; discountEgp?: number | null; discountStatus?: string | null; payment: string; governorate: string; phone: string }) {
  // discountEgp is the APPROVED extra discount (0 otherwise); the public select does not even read discountStatus
  const discount = typeof o.discountEgp === 'number' && o.discountEgp > 0 && (o.discountStatus ?? 'approved') === 'approved' ? o.discountEgp : 0;
  return {
    code: o.code,
    ...trackSteps(o),
    items: (o.items ?? []).map((x) => (x.kind === 'package' ? { kind: 'package' as const, packageId: x.packageId ?? null, qty: x.qty, lineEgp: x.lineEgp } : { model: x.model ?? '', qty: x.qty, lineEgp: x.lineEgp })),
    ...(discount ? { discountEgp: discount } : {}),
    totalEgp: o.totalEgp, deliveryEgp: o.deliveryEgp, payment: o.payment, governorate: o.governorate, phone: maskPhone(o.phone),
  };
}

/**
 * Status timestamps, set server-side when the status changes (never from the client). Moving forward stamps the new
 * status (and keeps earlier stamps); moving back clears the stamps of the later steps; leaving CANCELLED clears it.
 */
export function stampStatus(prev: Stamped & Record<string, unknown>, next: string, by: string, now = new Date().toISOString()): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const field = { CONFIRMED: 'confirmed', SHIPPED: 'shipped', DELIVERED: 'delivered', CANCELLED: 'cancelled' }[next];
  if (field && !prev[`${field}At`]) { out[`${field}At`] = now; out[`${field}By`] = by; }
  if (next !== 'CANCELLED') {
    if (prev.cancelledAt) { out.cancelledAt = null; out.cancelledBy = null; }
    const rank = STEP_KEYS.indexOf(next as StepKey);
    (['confirmed', 'shipped', 'delivered'] as const).forEach((f, i) => { if (i + 1 > rank && prev[`${f}At`]) { out[`${f}At`] = null; out[`${f}By`] = null; } });
  }
  return out;
}

// ---- E-mail login codes (stateless challenge in an httpOnly cookie; attempts counted in the shared rate limiter) ------
export const normEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
export const emailOk = (v: string) => v.length <= 120 && /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]{2,}$/.test(v);
export function newLoginCode(env: NodeJS.ProcessEnv = process.env): string {
  // the same compile-time test switch as the staff e-mail code: dropped from normal builds
  if (process.env.OTONOM_TEST_HARNESS_BUILD === '1' && env.OTONOM_EMAIL_PROVIDER === 'test' && env.OTONOM_EMAIL_TEST_MODE === '1' && env.VERCEL !== '1' && /^\d{6}$/.test(env.OTONOM_EMAIL_OTP_TEST_CODE ?? '')) return env.OTONOM_EMAIL_OTP_TEST_CODE!;
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}
export type CodeChallenge = { n: string; e: string; d: string; exp: number; claim?: string };
export function codeChallenge(email: string, code: string, claim: string | undefined, now = Date.now(), env: NodeJS.ProcessEnv = process.env): string {
  const n = randomBytes(12).toString('base64url');
  return sealed('code', { n, e: email, d: sign('code-digest', `${n}:${email}:${code}`, env), exp: now + CODE_TTL_MS, ...(claim ? { claim } : {}) }, env);
}
export function readChallenge(token: unknown, now = Date.now(), env: NodeJS.ProcessEnv = process.env): CodeChallenge | null {
  const c = unseal<CodeChallenge>('code', token, now, env);
  return c && typeof c.n === 'string' && typeof c.e === 'string' && typeof c.d === 'string' ? c : null;
}
export const codeMatches = (c: CodeChallenge, code: unknown, env: NodeJS.ProcessEnv = process.env) =>
  typeof code === 'string' && /^\d{6}$/.test(code) && signatureOk('code-digest', `${c.n}:${c.e}:${code}`, c.d, env);

// ---- Customer session ------------------------------------------------------------------------------------------------
export type Session = { id: string; v: number; exp: number };
export const sessionToken = (id: string | number, version: number, now = Date.now(), env: NodeJS.ProcessEnv = process.env) =>
  sealed('session', { id: String(id), v: version, r: randomBytes(6).toString('base64url'), exp: now + SESSION_DAYS * 86_400_000 }, env);
export function readSession(token: unknown, now = Date.now(), env: NodeJS.ProcessEnv = process.env): Session | null {
  const s = unseal<Session>('session', token, now, env);
  return s && typeof s.id === 'string' && Number.isInteger(s.v) ? s : null;
}
export function cookieValue(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
export function setCookie(name: string, value: string, maxAgeSec: number, secure: boolean, path = '/'): string {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

// ---- Google (OpenID Connect, authorization code + PKCE + state + nonce) ---------------------------------------------
export const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
export const googleConfig = (env: NodeJS.ProcessEnv = process.env) => {
  const id = env.OTONOM_GOOGLE_CLIENT_ID?.trim() ?? '';
  const secret = env.OTONOM_GOOGLE_CLIENT_SECRET?.trim() ?? '';
  return /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) && secret.length >= 10 ? { id, secret } : null;
};
/** PKCE S256: base64url(sha256(verifier)). */
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

/**
 * The ID token comes straight from Google's token endpoint over TLS, so (OIDC Core 3.1.3.7) TLS stands in for the
 * signature check; the claims are still checked: issuer, audience, expiry, nonce and a verified e-mail.
 */
export function googleClaims(idToken: unknown, clientId: string, nonce: string, now = Date.now()): { sub: string; email: string; name: string } | null {
  if (typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  let c: Record<string, unknown>;
  try { c = JSON.parse(unb64(parts[1]!)); } catch { return null; }
  const audOk = c.aud === clientId || (Array.isArray(c.aud) && c.aud.includes(clientId) && c.azp === clientId);
  const issOk = c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com';
  const expOk = typeof c.exp === 'number' && c.exp * 1000 > now && (typeof c.iat !== 'number' || c.iat * 1000 < now + 5 * 60_000);
  const email = normEmail(c.email);
  if (!audOk || !issOk || !expOk || c.nonce !== nonce || c.email_verified !== true || !emailOk(email) || typeof c.sub !== 'string' || !c.sub) return null;
  return { sub: c.sub, email, name: typeof c.name === 'string' ? c.name.slice(0, 60) : '' };
}
