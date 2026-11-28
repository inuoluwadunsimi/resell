import { assertKobo, type Kobo } from './money.js';

/** Fee rates in basis points (1 bps = 0.01%). */
export interface FeeConfig {
  sellerBps: number;
  buyerBps: number;
}

export const DEFAULT_FEE_CONFIG: FeeConfig = {
  sellerBps: 500, // 5%
  buyerBps: 300, // 3%
};

export interface FeeBreakdown {
  /** Price agreed for the ticket (fixed price or winning bid). */
  price: Kobo;
  buyerFee: Kobo;
  sellerFee: Kobo;
  /** What the buyer pays in total. */
  buyerTotal: Kobo;
  /** What the seller receives when escrow is released. */
  sellerPayout: Kobo;
  /** Platform revenue for this sale. */
  platformRevenue: Kobo;
}

function bpsOf(amount: Kobo, bps: number): Kobo {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new RangeError(`Invalid basis points: ${bps}`);
  }
  // Integer arithmetic, rounded half-up to the nearest kobo.
  return Math.floor((amount * bps + 5_000) / 10_000);
}

export function computeFees(price: Kobo, config: FeeConfig = DEFAULT_FEE_CONFIG): FeeBreakdown {
  assertKobo(price);
  const buyerFee = bpsOf(price, config.buyerBps);
  const sellerFee = bpsOf(price, config.sellerBps);
  return {
    price,
    buyerFee,
    sellerFee,
    buyerTotal: price + buyerFee,
    sellerPayout: price - sellerFee,
    platformRevenue: buyerFee + sellerFee,
  };
}
