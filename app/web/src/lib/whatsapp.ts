/**
 * New-order alert through the official WhatsApp Cloud API (Meta), R5 (owner 2026-11-29). One utility template message
 * to the owner's number from the store settings. Server-side only, after the order is saved: a missing setting or a
 * failed call returns a status and never throws, so an order is never blocked or failed by its alert. The token is
 * read from the environment and never logged.
 */
import { itemSummary } from './store.ts';

type FetchLike = typeof fetch;
export type AlertResult = 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
export type OrderAlert = { code: string; items: Array<{ model: string; qty: number }>; totalEgp: number; phone: string; governorate: string; adminUrl: string };

/** Graph API version pinned on purpose (a version change is a code change). */
export const GRAPH_VERSION = 'v21.0';

export function whatsappConfig(env: NodeJS.ProcessEnv = process.env) {
  const token = env.OTONOM_WHATSAPP_TOKEN?.trim() ?? '';
  const phoneNumberId = env.OTONOM_WHATSAPP_PHONE_NUMBER_ID?.trim() ?? '';
  const template = env.OTONOM_WHATSAPP_TEMPLATE?.trim() || 'new_order_alert';
  const lang = env.OTONOM_WHATSAPP_TEMPLATE_LANG?.trim() || 'ar';
  const ok = token.length >= 20 && /^\d{5,30}$/.test(phoneNumberId) && /^[a-z0-9_]{1,512}$/.test(template) && /^[a-z]{2}(_[A-Z]{2})?$/.test(lang);
  return ok ? { token, phoneNumberId, template, lang } : null;
}

/** E.164 (+20…) → the digits WhatsApp expects in `to`; null when it is not a plausible number. */
export const waRecipient = (e164: unknown): string | null => (typeof e164 === 'string' && /^\+[1-9]\d{7,14}$/.test(e164.trim()) ? e164.trim().slice(1) : null);

/** The Cloud API body: template with 6 body parameters (code, items, total, customer mobile, governorate, admin link). */
export function orderAlertPayload(to: string, template: string, lang: string, a: OrderAlert) {
  const p = (text: string) => ({ type: 'text', text: text.slice(0, 1024) });
  return {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: template,
      language: { code: lang },
      components: [
        { type: 'body', parameters: [p(a.code), p(itemSummary(a.items, 'ar')), p(`${a.totalEgp.toLocaleString('en-US')} ج.م`), p(a.phone), p(a.governorate), p(a.adminUrl)] },
      ],
    },
  };
}

export async function sendOrderAlert(recipientE164: unknown, alert: OrderAlert, env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch): Promise<AlertResult> {
  const cfg = whatsappConfig(env);
  const to = waRecipient(recipientE164);
  if (!cfg || !to) return 'NOT_CONFIGURED';
  try {
    const res = await fetcher(`https://graph.facebook.com/${GRAPH_VERSION}/${cfg.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(orderAlertPayload(to, cfg.template, cfg.lang, alert)),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.warn(`[whatsapp] order alert failed: HTTP ${res.status}`);
      return 'FAILED';
    }
    const j = (await res.json().catch(() => null)) as { messages?: Array<{ id?: unknown }> } | null;
    return typeof j?.messages?.[0]?.id === 'string' ? 'SENT' : 'FAILED';
  } catch {
    console.warn('[whatsapp] order alert failed: network');
    return 'FAILED';
  }
}
