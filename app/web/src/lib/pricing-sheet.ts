/**
 * R10: the two official price sheets (management, 7 Dec 2026) — the SEED values and the test reference.
 * Holds B2B numbers, so it is imported only by the seed script, the admin and tests — never by public-site code
 * (the leak scan and test/r10-leak.test.ts check that no public module imports it).
 */
import type { SmartHomePackageId } from './smart-home-packages.ts';
import type { PriceList, PriceTable } from './pricing.ts';

/** The two official sheets (management, 7 Dec 2026): the seed values. */
export const SHEET_PRICES: PriceTable = {
  r16: { unit: 9000, install: 0, unitB2b: 7000, installB2b: 0 },
  r6: { unit: 5000, install: 0, unitB2b: 4350, installB2b: 0 },
  r4: { unit: 4500, install: 0, unitB2b: 4000, installB2b: 0 },
  alexa: { unit: 4500, install: 1150, unitB2b: 4500, installB2b: 1150 },
  ir: { unit: 1600, install: 400, unitB2b: 1600, installB2b: 400 },
  gas: { unit: 1000, install: 250, unitB2b: 1000, installB2b: 250 },
  lock: { unit: 10000, install: 2500, unitB2b: 10000, installB2b: 2500 },
  panel: { unit: 6000, install: 1500, unitB2b: 6000, installB2b: 1500 },
};
/** The package totals both sheets print (a check on the arithmetic, never a source). */
export const SHEET_PACKAGE_TOTALS: Record<SmartHomePackageId, Record<PriceList, number>> = {
  essential: { b2c: 25_400, b2b: 23_400 },
  plus: { b2c: 34_400, b2b: 30_400 },
  premium: { b2c: 46_900, b2b: 42_900 },
};
