import { formatNaira, koboToNaira, nairaToKobo } from './money.js';

describe('money', () => {
  it('converts naira to kobo without float drift', () => {
    expect(nairaToKobo(0.1 + 0.2)).toBe(30);
    expect(nairaToKobo(25_000)).toBe(2_500_000);
    expect(nairaToKobo(19.99)).toBe(1_999);
  });

  it('round-trips kobo to naira', () => {
    expect(koboToNaira(2_500_050)).toBe(25_000.5);
  });

  it('rejects negative and fractional kobo', () => {
    expect(() => koboToNaira(-1)).toThrow(RangeError);
    expect(() => koboToNaira(1.5)).toThrow(RangeError);
  });

  it('formats as naira', () => {
    expect(formatNaira(2_500_000)).toMatch(/25,000/);
    expect(formatNaira(2_500_000)).toContain('₦');
  });
});
