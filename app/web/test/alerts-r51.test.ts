import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingTelegramText, combineAlerts, orderTelegramText, sendTelegram, telegramConfig, telegramPayload } from '../src/lib/telegram.ts';
import { leadsNotifyList, leadsNotifyTo, sendTeamMail } from '../src/lib/notify-email.ts';

// R5.1 alerts: mocked fetch only, never a real Telegram or Resend call. The token is built at run time (no literal).
const TOKEN = '1'.repeat(9) + ':' + 'A'.repeat(35);
const TG = { OTONOM_TELEGRAM_BOT_TOKEN: TOKEN, OTONOM_TELEGRAM_CHAT_IDS: '111, 222 ,bad,111' } as unknown as NodeJS.ProcessEnv;
const ORDER = { code: 'ORD-2026-ABCDEF', items: [{ model: '16r', qty: 2 }, { model: '4r', qty: 1 }], totalEgp: 22500, phone: '+201000000077', governorate: 'الجيزة', payment: 'cod' };
const LINK = 'https://admin.example/admin/collections/orders/7';
type Seen = { url: string; body: { chat_id: string; text: string; parse_mode?: string; reply_markup?: { inline_keyboard: Array<Array<{ text: string; url: string }>> } } };
const recorder = (ok: (n: number) => boolean) => {
  const seen: Seen[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return ok(seen.length) ? new Response('{"ok":true}', { status: 200 }) : new Response('{"ok":false}', { status: 400 });
  }) as unknown as typeof fetch;
  return { seen, f };
};

test('Telegram: config needs a token and numeric chat ids (deduped)', () => {
  assert.deepEqual(telegramConfig(TG)?.chatIds, ['111', '222']);
  assert.equal(telegramConfig({ ...TG, OTONOM_TELEGRAM_BOT_TOKEN: 'short' }), null);
  assert.equal(telegramConfig({ ...TG, OTONOM_TELEGRAM_CHAT_IDS: 'abc' }), null);
  assert.equal(telegramConfig({} as NodeJS.ProcessEnv), null);
});

test('Telegram: plain-text order and booking messages, one «افتح الطلب» button on https only', () => {
  const text = orderTelegramText(ORDER);
  assert.deepEqual(text.split('\n'), ['طلب جديد ORD-2026-ABCDEF', 'البوردات: 2× 16R، 1× 4R', 'الإجمالي: 22,500 ج.م', 'موبايل الزبون: +201000000077', 'المحافظة: الجيزة', 'طريقة الدفع: الدفع عند الاستلام']);
  assert.deepEqual(bookingTelegramText({ ref: 'BK-2026-TEST01', package: 'plus', phone: '+201000000077' }).split('\n'), ['حجز جديد BK-2026-TEST01', 'الباقة: Plus', 'الموبايل: +201000000077']);
  const p = telegramPayload('111', '<b>x</b>', LINK);
  assert.equal('parse_mode' in p, false, 'never a parse_mode');
  assert.equal(p.text, '<b>x</b>');
  assert.deepEqual(p.reply_markup, { inline_keyboard: [[{ text: 'افتح الطلب', url: LINK }]] });
  assert.equal('reply_markup' in telegramPayload('111', 'x', 'http://localhost:3301/admin'), false);
});

test('Telegram: one call per chat; SENT if one chat got it, FAILED if all failed, NOT_CONFIGURED without config', async () => {
  const all = recorder(() => true);
  assert.equal(await sendTelegram(orderTelegramText(ORDER), LINK, TG, all.f), 'SENT');
  assert.deepEqual(all.seen.map((s) => s.body.chat_id), ['111', '222']);
  assert.equal(all.seen[0]!.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(all.seen[0]!.body.parse_mode, undefined);
  assert.equal(await sendTelegram('x', LINK, TG, recorder((n) => n === 2).f), 'SENT');
  assert.equal(await sendTelegram('x', LINK, TG, recorder(() => false).f), 'FAILED');
  assert.equal(await sendTelegram('x', LINK, TG, (async () => { throw new Error('offline'); }) as unknown as typeof fetch), 'FAILED');
  const none = recorder(() => true);
  assert.equal(await sendTelegram('x', LINK, {} as NodeJS.ProcessEnv, none.f), 'NOT_CONFIGURED');
  assert.equal(none.seen.length, 0);
});

const MAIL = { OTONOM_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k'.repeat(30), OTONOM_EMAIL_FROM: 'OTONOM <orders@otonomiot.com>', OTONOM_LEADS_NOTIFY_TO: ' A@Example.com, bad, b@example.com ,a@example.com' } as unknown as NodeJS.ProcessEnv;
const BODY = { subject: 'طلب جديد ORD-2026-ABCDEF — New order', text: 't', html: '<p>t</p>' };
const mailRecorder = (ok: (to: string) => boolean) => {
  const seen: Array<{ to: string; idem: string }> = [];
  const f = (async (_url: string, init: RequestInit) => {
    const to = (JSON.parse(String(init.body)) as { to: string[] }).to[0]!;
    seen.push({ to, idem: (init.headers as Record<string, string>)['idempotency-key']! });
    return ok(to) ? new Response('{"id":"m1"}', { status: 200 }) : new Response('{}', { status: 500 });
  }) as unknown as typeof fetch;
  return { seen, f };
};

test('E-mail: OTONOM_LEADS_NOTIFY_TO is a comma list, each address validated', () => {
  assert.deepEqual(leadsNotifyList(MAIL), ['a@example.com', 'b@example.com']);
  assert.equal(leadsNotifyTo(MAIL), 'a@example.com');
  assert.deepEqual(leadsNotifyList({ OTONOM_LEADS_NOTIFY_TO: 'not-an-email' } as unknown as NodeJS.ProcessEnv), []);
});

test('E-mail: one call and one idempotency key per recipient; one-ok SENT, all-fail FAILED, none NOT_CONFIGURED', async () => {
  const all = mailRecorder(() => true);
  assert.equal(await sendTeamMail(BODY, 'otonom-order-ORD-2026-ABCDEF', MAIL, all.f), 'SENT');
  assert.deepEqual(all.seen, [{ to: 'a@example.com', idem: 'otonom-order-ORD-2026-ABCDEF' }, { to: 'b@example.com', idem: 'otonom-order-ORD-2026-ABCDEF-1' }]);
  assert.equal(await sendTeamMail(BODY, 'k', MAIL, mailRecorder((to) => to === 'b@example.com').f), 'SENT');
  assert.equal(await sendTeamMail(BODY, 'k', MAIL, mailRecorder(() => false).f), 'FAILED');
  const none = mailRecorder(() => true);
  assert.equal(await sendTeamMail(BODY, 'k', { ...MAIL, OTONOM_LEADS_NOTIFY_TO: '' }, none.f), 'NOT_CONFIGURED');
  assert.equal(await sendTeamMail(BODY, 'k', { ...MAIL, RESEND_API_KEY: '' }, none.f), 'NOT_CONFIGURED');
  assert.equal(none.seen.length, 0);
});

test('Order alert status combines the channels', () => {
  assert.equal(combineAlerts('NOT_CONFIGURED', 'FAILED', 'SENT'), 'SENT');
  assert.equal(combineAlerts('NOT_CONFIGURED', 'FAILED', 'FAILED'), 'FAILED');
  assert.equal(combineAlerts('NOT_CONFIGURED', 'NOT_CONFIGURED', 'NOT_CONFIGURED'), 'NOT_CONFIGURED');
});
