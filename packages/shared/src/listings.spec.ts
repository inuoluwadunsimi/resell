import { createEventSchema, listingInputSchema } from './listings.js';

const eventId = '5f1c1f7e-8d2a-4b8a-9a43-1d1b8a3c9e11';

describe('createEventSchema', () => {
  it('trims and requires an ISO datetime with offset', () => {
    expect(
      createEventSchema.parse({
        name: '  Burna Boy Live ',
        venue: 'Eko Convention Centre',
        city: 'Lagos',
        startsAt: '2027-01-10T19:00:00+01:00',
        category: 'concert',
      }).name,
    ).toBe('Burna Boy Live');
    expect(
      createEventSchema.safeParse({
        name: 'Show',
        venue: 'V',
        city: 'Lagos',
        startsAt: '10/01/2027',
        category: 'concert',
      }).success,
    ).toBe(false);
  });
});

describe('listingInputSchema', () => {
  const base = { eventId, ticketCount: 2, ticketType: 'Regular' };

  it('accepts a fixed-price listing', () => {
    expect(
      listingInputSchema.parse({ ...base, type: 'fixed', priceKobo: 2_500_000 }),
    ).toMatchObject({
      type: 'fixed',
      priceKobo: 2_500_000,
    });
  });

  it('requires auction fields', () => {
    expect(
      listingInputSchema.safeParse({ ...base, type: 'auction', startPriceKobo: 1_000_000 }).success,
    ).toBe(false);
    expect(
      listingInputSchema.safeParse({
        ...base,
        type: 'auction',
        startPriceKobo: 1_000_000,
        minIncrementKobo: 50_000,
        auctionEndsAt: '2027-01-09T19:00:00Z',
      }).success,
    ).toBe(true);
  });

  it('rejects a reserve below the starting price', () => {
    const result = listingInputSchema.safeParse({
      ...base,
      type: 'auction',
      startPriceKobo: 1_000_000,
      reservePriceKobo: 500_000,
      minIncrementKobo: 50_000,
      auctionEndsAt: '2027-01-09T19:00:00Z',
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toMatch(/reservePriceKobo/);
  });

  it('enforces price bounds and whole kobo', () => {
    expect(listingInputSchema.safeParse({ ...base, type: 'fixed', priceKobo: 9_999 }).success).toBe(
      false,
    );
    expect(
      listingInputSchema.safeParse({ ...base, type: 'fixed', priceKobo: 10_000.5 }).success,
    ).toBe(false);
    expect(
      listingInputSchema.safeParse({ ...base, type: 'fixed', priceKobo: 10_000_000_001 }).success,
    ).toBe(false);
  });

  it('caps tickets per listing', () => {
    expect(
      listingInputSchema.safeParse({ ...base, ticketCount: 11, type: 'fixed', priceKobo: 100_000 })
        .success,
    ).toBe(false);
  });
});
