/**
 * R9 checkout form helpers (client and tests): the friendly per-field messages (the booking form's wording), the field
 * order used to focus the first problem, and the client-side wait that keeps a fast «اطلب» clear of the server's
 * minimum-fill-time guard. The server keeps every check (validateOrder, the signed token, the honeypot).
 */
import { LEAD_MIN_FILL_MS } from './leads.ts';
import type { OrderErrors } from './store.ts';

/** The visible fields, top to bottom: the first one with an error gets the scroll and the focus. */
export const CHECKOUT_FIELDS = ['name', 'phone', 'email', 'governorate', 'area', 'address', 'note', 'payment', 'consent'] as const;
export type CheckoutField = (typeof CHECKOUT_FIELDS)[number];

const MESSAGES: Record<CheckoutField, Record<string, [string, string]>> = {
  name: {
    REQUIRED: ['اكتب اسمك.', 'Enter your name.'],
    TOO_SHORT: ['الاسم لازم يكون حرفين على الأقل.', 'Your name needs at least 2 characters.'],
    TOO_LONG: ['الاسم طويل شوية، خلّيه 60 حرف بالكتير.', 'That is a bit long: 60 characters at most.'],
  },
  phone: {
    REQUIRED: ['اكتب رقم موبايل مصري صحيح، مثلًا 01012345678.', 'Enter a valid Egyptian mobile number, e.g. 01012345678.'],
    EGYPTIAN_MOBILE: ['اكتب رقم موبايل مصري صحيح، مثلًا 01012345678.', 'Enter a valid Egyptian mobile number, e.g. 01012345678.'],
  },
  email: { INVALID: ['اكتب إيميل صحيح، أو سيبه فاضي.', 'Enter a valid e-mail, or leave it empty.'] },
  governorate: { REQUIRED: ['اختار المحافظة.', 'Choose your governorate.'] },
  area: {
    REQUIRED: ['اكتب المنطقة.', 'Enter your area.'],
    TOO_LONG: ['المنطقة طويلة شوية، خلّيها 80 حرف بالكتير.', 'That is a bit long: 80 characters at most.'],
  },
  address: {
    REQUIRED: ['اكتب العنوان.', 'Enter your address.'],
    TOO_LONG: ['العنوان طويل شوية، خلّيه 300 حرف بالكتير.', 'That is a bit long: 300 characters at most.'],
  },
  note: { TOO_LONG: ['الملاحظة أطول من 500 حرف.', 'The note is longer than 500 characters.'] },
  payment: { UNAVAILABLE: ['اختار طريقة الدفع.', 'Choose a payment method.'], REQUIRED: ['اختار طريقة الدفع.', 'Choose a payment method.'] },
  consent: { REQUIRED: ['لازم توافق علشان نكمّل.', 'You need to agree to continue.'] },
};
const FALLBACK: [string, string] = ['القيمة دي مش مظبوطة.', 'This value is not valid.'];

/** The message for a field and an error code (client or server 422), in the page language. */
export function fieldMessage(field: CheckoutField, code: string, locale: 'ar' | 'en'): string {
  return (MESSAGES[field][code] ?? FALLBACK)[locale === 'ar' ? 0 : 1];
}

/** Only the visible fields' errors, in page order (lines, locale and the key are not fields people can fix here). */
export function visibleErrors(errors: OrderErrors | Record<string, string | undefined>): Partial<Record<CheckoutField, string>> {
  const out: Partial<Record<CheckoutField, string>> = {};
  for (const f of CHECKOUT_FIELDS) {
    const code = (errors as Record<string, string | undefined>)[f];
    if (code) out[f] = code;
  }
  return out;
}

export const firstInvalid = (errors: Partial<Record<CheckoutField, string>>): CheckoutField | null => CHECKOUT_FIELDS.find((f) => errors[f]) ?? null;

/**
 * Client safety margin on top of the server's minimum fill time. The client counts from the moment the form mounted,
 * which is always after the server signed the token (the token is rendered into the page first), so the client's
 * elapsed time never exceeds the server's; the margin covers clock drift between server instances.
 */
export const ORDER_WAIT_MARGIN_MS = 500;
/** The minimum time between the form mounting and the order being sent: LEAD_MIN_FILL_MS (3000) + 500 = 3500 ms. */
export const ORDER_MIN_WAIT_MS = LEAD_MIN_FILL_MS + ORDER_WAIT_MARGIN_MS;

/** How long to wait before sending (0 = send now), given when the form mounted and now (same monotonic clock). */
export function orderWaitMs(mountedAt: number, now: number): number {
  return Math.max(0, Math.ceil(ORDER_MIN_WAIT_MS - (now - mountedAt)));
}
