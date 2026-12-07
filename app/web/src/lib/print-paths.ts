/**
 * R10 (E, management 2026-12-07): the admin's printable pages, the price sheets (E1) and the order quote (E2). They
 * hold prices (the sheets also the contractor list), so the proxy marks them private and never indexed. Kept free of
 * imports so the request proxy stays small.
 */
export const PRICE_SHEET_PATH = '/admin/price-sheet';
export const QUOTE_PATH = '/admin/quote';
export const PRINT_PATHS = [PRICE_SHEET_PATH, QUOTE_PATH] as const;

/** Response headers of every printable page (set by src/proxy.ts). */
export const PRINT_HEADERS = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } as const;

export const isPrintPath = (pathname: string) => PRINT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The sheet link of one list and language (the Prices page buttons use it). */
export const priceSheetHref = (tier: 'b2c' | 'b2b', lang: 'ar' | 'en') => `${PRICE_SHEET_PATH}?tier=${tier}&lang=${lang}`;

/** The quote link of one order (the «عرض سعر» button uses it). */
export const quoteHref = (orderId: string | number, lang: 'ar' | 'en') => `${QUOTE_PATH}?order=${encodeURIComponent(String(orderId))}&lang=${lang}`;
