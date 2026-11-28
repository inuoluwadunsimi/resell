/**
 * All monetary amounts in the system are integer kobo (1 NGN = 100 kobo).
 * Never store or compute money as floating-point naira.
 */
export type Kobo = number;

export const KOBO_PER_NAIRA = 100;
export const CURRENCY = 'NGN' as const;

export function assertKobo(value: number): asserts value is Kobo {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`Invalid kobo amount: ${value}`);
  }
}

/** Converts a naira amount (up to 2 decimal places) to kobo. */
export function nairaToKobo(naira: number): Kobo {
  const kobo = Math.round(naira * KOBO_PER_NAIRA);
  assertKobo(kobo);
  return kobo;
}

export function koboToNaira(kobo: Kobo): number {
  assertKobo(kobo);
  return kobo / KOBO_PER_NAIRA;
}

const nairaFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: CURRENCY,
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatNaira(kobo: Kobo): string {
  return nairaFormatter.format(koboToNaira(kobo));
}
