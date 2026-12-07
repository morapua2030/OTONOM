import type { Locale } from './i18n.ts';

/**
 * R9 (D3): one counting helper for the whole site. Arabic counted nouns follow the owner's rule:
 * 1 قناة · 2 قناتين · 3–10 قنوات · 11+ قناة (the same for أوضة / أوضتين / أوض / أوضة). English: 1 channel · 2 channels.
 * Use it in the copy, the channel calculator, the simulator and the WhatsApp messages; never hand-write «N قنوات».
 */
export type CountNoun = { ar: { one: string; two: string; few: string; many: string }; en: { one: string; other: string } };

export const NOUNS = {
  channel: { ar: { one: 'قناة', two: 'قناتين', few: 'قنوات', many: 'قناة' }, en: { one: 'channel', other: 'channels' } },
  room: { ar: { one: 'أوضة', two: 'أوضتين', few: 'أوض', many: 'أوضة' }, en: { one: 'room', other: 'rooms' } },
  // R10 (E2): «العرض ساري لمدة 7 أيام» / "Valid for 7 days"
  day: { ar: { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوم' }, en: { one: 'day', other: 'days' } },
} as const satisfies Record<string, CountNoun>;

/** The noun form for a count, without the number. */
export function countForm(n: number, noun: CountNoun, locale: Locale): string {
  const abs = Math.abs(n);
  if (locale === 'en') return abs === 1 ? noun.en.one : noun.en.other;
  if (abs === 1) return noun.ar.one;
  if (abs === 2) return noun.ar.two;
  if (abs >= 3 && abs <= 10) return noun.ar.few;
  return noun.ar.many;
}

/** «16 قناة», «2 قناتين», «6 قنوات», "16 channels". Latin digits in both locales (lib/format.ts convention). */
export function countText(n: number, noun: CountNoun, locale: Locale): string {
  return `${n} ${countForm(n, noun, locale)}`;
}

export const channels = (n: number, locale: Locale) => countText(n, NOUNS.channel, locale);
export const rooms = (n: number, locale: Locale) => countText(n, NOUNS.room, locale);
export const days = (n: number, locale: Locale) => countText(n, NOUNS.day, locale);
