import type { Locale } from './i18n.ts';

/**
 * R9 (E2): who we are, the kicker on the smart-home inner pages (packages, controllers, the product pages, smart home
 * and try). It replaces the old «OTONOM Smart Home» year kicker. Arabic has a Latin run (OTONOM): render it through <Bidi>.
 * A tiny module on its own so the client simulator can use it without pulling the page copy into its bundle.
 */
export const WHO_WE_ARE: Record<Locale, string> = {
  ar: 'OTONOM · شركة هندسية مصرية بتصمّم وتركّب المنزل الذكي',
  en: 'OTONOM · An Egyptian engineering company that designs and installs smart homes',
};
