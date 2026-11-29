/**
 * New-order and new-booking alerts by Telegram bot, R5.1 (owner 2026-11-29). Server-side only, after the order or
 * booking is saved: a missing setting or a failed call returns a status and never throws. Plain text only (no
 * parse_mode), so customer text can never inject markup. The bot token is read from the environment and never logged.
 */
import { itemSummary } from './store.ts';

type FetchLike = typeof fetch;
export type TelegramResult = 'SENT' | 'FAILED' | 'NOT_CONFIGURED';

const PAY: Record<string, string> = { cod: 'الدفع عند الاستلام', vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي' };
const PKG: Record<string, string> = { premium: 'Premium', plus: 'Plus', essential: 'Essential', unsure: 'مش متأكد' };

export function telegramConfig(env: NodeJS.ProcessEnv = process.env) {
  const token = env.OTONOM_TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const chatIds = [...new Set((env.OTONOM_TELEGRAM_CHAT_IDS ?? '').split(',').map((s) => s.trim()).filter((s) => /^-?\d{1,20}$/.test(s)))].slice(0, 10);
  return /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/.test(token) && chatIds.length ? { token, chatIds } : null;
}

export function orderTelegramText(o: { code: string; items: Array<{ model: string; qty: number }>; totalEgp: number; phone: string; governorate: string; payment: string }) {
  return [`طلب جديد ${o.code}`, `البوردات: ${itemSummary(o.items, 'ar')}`, `الإجمالي: ${o.totalEgp.toLocaleString('en-US')} ج.م`, `موبايل الزبون: ${o.phone}`, `المحافظة: ${o.governorate}`, `طريقة الدفع: ${PAY[o.payment] ?? o.payment}`].join('\n');
}

export function bookingTelegramText(b: { ref: string; package: string; phone: string }) {
  return [`حجز جديد ${b.ref}`, `الباقة: ${PKG[b.package] ?? b.package}`, `الموبايل: ${b.phone}`].join('\n');
}

/** The sendMessage body for one chat; the «افتح الطلب» button only for an https admin link (Telegram refuses others). */
export function telegramPayload(chatId: string, text: string, openUrl: string) {
  return {
    chat_id: chatId,
    text: text.slice(0, 4000),
    disable_web_page_preview: true,
    ...(/^https:\/\//.test(openUrl) ? { reply_markup: { inline_keyboard: [[{ text: 'افتح الطلب', url: openUrl }]] } } : {}),
  };
}

/** Sends to every configured chat; SENT when at least one chat got it. */
export async function sendTelegram(text: string, openUrl: string, env: NodeJS.ProcessEnv = process.env, fetcher: FetchLike = fetch): Promise<TelegramResult> {
  const cfg = telegramConfig(env);
  if (!cfg) return 'NOT_CONFIGURED';
  const results = await Promise.all(
    cfg.chatIds.map(async (chatId) => {
      const r = await fetcher(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(telegramPayload(chatId, text, openUrl)),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      const j = r?.ok ? ((await r.json().catch(() => null)) as { ok?: unknown } | null) : null;
      return j?.ok === true;
    }),
  );
  if (results.some(Boolean)) return 'SENT';
  console.warn('[notify] telegram alert failed');
  return 'FAILED';
}

/** One order status from every channel: SENT if any delivered, FAILED if every configured one failed, else NOT_CONFIGURED. */
export function combineAlerts(...results: TelegramResult[]): TelegramResult {
  if (results.includes('SENT')) return 'SENT';
  return results.includes('FAILED') ? 'FAILED' : 'NOT_CONFIGURED';
}
