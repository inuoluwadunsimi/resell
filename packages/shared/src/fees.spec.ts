import { computeFees } from './fees.js';

describe('computeFees', () => {
  it('applies 5% seller and 3% buyer fees by default', () => {
    const fees = computeFees(5_000_000); // ₦50,000
    expect(fees).toEqual({
      price: 5_000_000,
      buyerFee: 150_000,
      sellerFee: 250_000,
      buyerTotal: 5_150_000,
      sellerPayout: 4_750_000,
      platformRevenue: 400_000,
    });
  });

  it('always balances: buyerTotal = sellerPayout + platformRevenue', () => {
    for (const price of [1, 33, 99_999, 1_234_567, 987_654_321]) {
      const f = computeFees(price);
      expect(f.buyerTotal).toBe(f.sellerPayout + f.platformRevenue);
      expect(Number.isInteger(f.buyerFee) && Number.isInteger(f.sellerFee)).toBe(true);
    }
  });

  it('rounds half-up to the nearest kobo', () => {
    // 50 kobo * 3% = 1.5 -> 2 ; 50 * 5% = 2.5 -> 3
    expect(computeFees(50)).toMatchObject({ buyerFee: 2, sellerFee: 3 });
  });

  it('supports custom fee config', () => {
    expect(computeFees(10_000, { sellerBps: 1_000, buyerBps: 0 })).toMatchObject({
      buyerFee: 0,
      sellerFee: 1_000,
      sellerPayout: 9_000,
    });
  });

  it('rejects invalid input', () => {
    expect(() => computeFees(-1)).toThrow(RangeError);
    expect(() => computeFees(100, { sellerBps: 20_000, buyerBps: 0 })).toThrow(RangeError);
  });
});
