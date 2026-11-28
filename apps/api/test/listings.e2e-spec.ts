import {
  NEW_SELLER_ACTIVE_LISTING_LIMIT,
  eventDetailSchema,
  publicListingSchema,
  sellerListingSchema,
  type EventDto,
  type SellerListingDto,
} from '@resell/shared';
import pg from 'pg';
import QRCode from 'qrcode';
import sharp from 'sharp';
import request from 'supertest';
import { createTestApp, signInNewUser, type TestApp } from './app.js';

const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

describe('events and listings', () => {
  let t: TestApp;
  let pool: pg.Pool;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  }, 30_000);

  afterAll(async () => {
    await pool.end();
    await t.app.close();
  });

  let seq = 0;
  const ticketPng = (payload = `TIX-${Date.now()}-${seq++}`) =>
    QRCode.toBuffer(payload, { width: 300 });

  /** Payout accounts come from Paystack in real life; insert one directly. */
  async function givePayoutAccount(userId: string) {
    await pool.query(
      `insert into bank_accounts (user_id, bank_code, bank_name, account_number, account_name, paystack_recipient_code, is_default)
       values ($1, '058', 'GTBank', $2, 'ADA SELLER', 'RCP_test', true)`,
      [
        userId,
        String(Date.now() + seq++)
          .slice(-10)
          .padStart(10, '0'),
      ],
    );
  }

  async function createEvent(
    cookie: string,
    overrides: Partial<Record<string, string>> = {},
  ): Promise<EventDto> {
    const res = await http()
      .post('/v1/events')
      .set('Cookie', cookie)
      .send({
        name: `Burna Boy Live ${seq++}`,
        venue: 'Eko Convention Centre',
        city: 'Lagos',
        startsAt: inHours(24 * 10),
        category: 'concert',
        ...overrides,
      })
      .expect(201);
    return res.body as EventDto;
  }

  async function draft(
    cookie: string,
    eventId: string,
    extra: Record<string, unknown> = {},
  ): Promise<SellerListingDto> {
    const res = await http()
      .post('/v1/listings')
      .set('Cookie', cookie)
      .send({
        eventId,
        type: 'fixed',
        ticketCount: 1,
        ticketType: 'Regular',
        priceKobo: 2_500_000,
        ...extra,
      })
      .expect(201);
    return sellerListingSchema.parse(res.body);
  }

  const upload = (cookie: string, listingId: string, file: Buffer, name = 'ticket.png') =>
    http()
      .post(`/v1/listings/${listingId}/tickets`)
      .set('Cookie', cookie)
      .attach('file', file, name);

  async function seller() {
    const s = await signInNewUser(t);
    await givePayoutAccount(s.userId);
    return s;
  }

  async function publishedListing(cookie: string, eventId: string, priceKobo = 2_500_000) {
    const l = await draft(cookie, eventId, { priceKobo });
    await upload(cookie, l.id, await ticketPng()).expect(201);
    await http().post(`/v1/listings/${l.id}/publish`).set('Cookie', cookie).expect(200);
    return l;
  }

  it('creates events and finds them with fuzzy lookup, but only lists events with tickets for buyers', async () => {
    const { cookie } = await signInNewUser(t);
    const event = await createEvent(cookie, { name: 'Asake Lungu Boy Tour', city: 'Abuja' });
    expect(event.slug).toMatch(/^asake-lungu-boy-tour-\d{4}-\d{2}-\d{2}-[a-f0-9]{6}$/);

    const lookup = await http()
      .get('/v1/events/lookup')
      .query({ q: 'asake lungu boi' })
      .set('Cookie', cookie)
      .expect(200);
    expect(lookup.body.items.map((e: EventDto) => e.id)).toContain(event.id);

    const browse = await http().get('/v1/events').query({ q: 'Asake' }).expect(200);
    expect(browse.body.items.map((e: EventDto) => e.id)).not.toContain(event.id);
  });

  it('rejects events in the past', async () => {
    const { cookie } = await signInNewUser(t);
    const res = await http()
      .post('/v1/events')
      .set('Cookie', cookie)
      .send({
        name: 'Old Show',
        venue: 'Venue',
        city: 'Lagos',
        startsAt: inHours(-1),
        category: 'concert',
      })
      .expect(422);
    expect(res.body.errorCode).toBe('event_in_past');
  });

  it('runs the full fixed-price flow: draft, upload, publish rules, public views', async () => {
    const s = await signInNewUser(t);
    const event = await createEvent(s.cookie);
    const listing = await draft(s.cookie, event.id, {
      ticketCount: 2,
      seatInfo: 'Row F',
      faceValueKobo: 2_000_000,
    });
    expect(listing).toMatchObject({ status: 'draft', ticketCount: 2, tickets: [] });

    const first = await upload(s.cookie, listing.id, await ticketPng()).expect(201);
    expect(first.body.tickets).toHaveLength(1);
    expect(first.body.tickets[0]).toMatchObject({
      barcodeDetected: true,
      contentType: 'image/png',
    });
    expect(first.body.ticketsVerified).toBe(true);

    // Not all files uploaded yet.
    let res = await http()
      .post(`/v1/listings/${listing.id}/publish`)
      .set('Cookie', s.cookie)
      .expect(422);
    expect(res.body.errorCode).toBe('ticket_files_missing');

    await upload(
      s.cookie,
      listing.id,
      await sharp(await ticketPng())
        .jpeg()
        .toBuffer(),
      't.jpg',
    ).expect(201);

    // No payout account yet.
    res = await http()
      .post(`/v1/listings/${listing.id}/publish`)
      .set('Cookie', s.cookie)
      .expect(422);
    expect(res.body.errorCode).toBe('payout_account_required');

    await givePayoutAccount(s.userId);
    res = await http()
      .post(`/v1/listings/${listing.id}/publish`)
      .set('Cookie', s.cookie)
      .expect(200);
    expect(res.body).toMatchObject({ status: 'active' });
    expect(res.body.publishedAt).toBeTruthy();

    // Editing a published listing is refused.
    res = await http()
      .put(`/v1/listings/${listing.id}`)
      .set('Cookie', s.cookie)
      .send({
        eventId: event.id,
        type: 'fixed',
        ticketCount: 2,
        ticketType: 'VIP',
        priceKobo: 1_000_000,
      })
      .expect(403);
    expect(res.body.errorCode).toBe('listing_not_draft');

    // Browse shows the event with count and lowest price.
    const browse = await http().get('/v1/events').query({ q: event.name }).expect(200);
    expect(browse.body.items.find((e: EventDto) => e.id === event.id)).toMatchObject({
      activeListingCount: 1,
      minPriceKobo: 2_500_000,
    });

    // Public views never include ticket files or reserve.
    const detail = eventDetailSchema.parse(
      (await http().get(`/v1/events/${event.slug}`).expect(200)).body,
    );
    expect(detail.listings.map((l) => l.id)).toEqual([listing.id]);
    const anon = await http().get(`/v1/listings/${listing.id}`).expect(200);
    expect(publicListingSchema.strict().safeParse(anon.body).success).toBe(true);
    expect(anon.body).not.toHaveProperty('tickets');
    expect(anon.body).toMatchObject({
      seatInfo: 'Row F',
      faceValueKobo: 2_000_000,
      ticketsVerified: true,
    });
  });

  it('hides drafts from everyone but the seller', async () => {
    const s = await seller();
    const other = await signInNewUser(t);
    const l = await draft(s.cookie, (await createEvent(s.cookie)).id);
    await http().get(`/v1/listings/${l.id}`).expect(404);
    await http().get(`/v1/listings/${l.id}`).set('Cookie', other.cookie).expect(404);
    const own = await http().get(`/v1/listings/${l.id}`).set('Cookie', s.cookie).expect(200);
    expect(own.body.tickets).toEqual([]);
  });

  it('blocks the same ticket being listed twice, even re-encoded, and releases it on cancel', async () => {
    const a = await seller();
    const b = await seller();
    const event = await createEvent(a.cookie);
    const png = await ticketPng('SAME-TICKET-001');

    const la = await draft(a.cookie, event.id, { ticketCount: 2 });
    await upload(a.cookie, la.id, png).expect(201);

    // Same ticket again on the same listing.
    let res = await upload(a.cookie, la.id, await sharp(png).webp().toBuffer(), 't.webp').expect(
      409,
    );
    expect(res.body.errorCode).toBe('ticket_duplicate_in_listing');

    // Another seller, as a screenshot-like JPEG: blocked while A's draft holds it.
    const lb = await draft(b.cookie, event.id);
    const screenshot = await sharp(png)
      .extend({ top: 200, bottom: 200, background: '#eee' })
      .jpeg()
      .toBuffer();
    res = await upload(b.cookie, lb.id, screenshot, 'shot.jpg').expect(409);
    expect(res.body.errorCode).toBe('ticket_already_listed');
    expect(JSON.stringify(res.body)).not.toContain(la.id); // doesn't reveal the other listing

    // A cancels: the ticket is released.
    await http().post(`/v1/listings/${la.id}/cancel`).set('Cookie', a.cookie).expect(200);
    await upload(b.cookie, lb.id, screenshot, 'shot.jpg').expect(201);
  });

  it('lets only one of two concurrent uploads of the same ticket win', async () => {
    const a = await seller();
    const b = await seller();
    const event = await createEvent(a.cookie);
    const [la, lb] = await Promise.all([draft(a.cookie, event.id), draft(b.cookie, event.id)]);
    const png = await ticketPng('RACE-TICKET-42');
    const results = await Promise.all([upload(a.cookie, la.id, png), upload(b.cookie, lb.id, png)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    // The loser's file was not left behind.
    const stored = t.tickets
      .keys()
      .filter((k) => k.startsWith(`listings/${la.id}/`) || k.startsWith(`listings/${lb.id}/`));
    expect(stored).toHaveLength(1);
  });

  it('accepts tickets without a barcode but marks them unverified', async () => {
    const s = await seller();
    const l = await draft(s.cookie, (await createEvent(s.cookie)).id);
    const plain = await sharp({
      create: { width: 400, height: 200, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer();
    const res = await upload(s.cookie, l.id, plain).expect(201);
    expect(res.body.tickets[0].barcodeDetected).toBe(false);
    expect(res.body.ticketsVerified).toBe(false);
  });

  it('validates ticket files', async () => {
    const s = await seller();
    const l = await draft(s.cookie, (await createEvent(s.cookie)).id);
    let res = await upload(
      s.cookie,
      l.id,
      Buffer.from('hello, I am not a ticket'),
      'ticket.png',
    ).expect(415);
    expect(res.body.errorCode).toBe('ticket_file_type');
    await upload(s.cookie, l.id, Buffer.alloc(10 * 1024 * 1024 + 1, 0x89), 'big.png').expect(413);
    await upload(s.cookie, l.id, await ticketPng()).expect(201);
    res = await upload(s.cookie, l.id, await ticketPng()).expect(422);
    expect(res.body.errorCode).toBe('ticket_files_complete');
  });

  it('lets sellers download and remove their own ticket files only', async () => {
    const s = await seller();
    const other = await signInNewUser(t);
    const l = await draft(s.cookie, (await createEvent(s.cookie)).id);
    const png = await ticketPng();
    const up = await upload(s.cookie, l.id, png).expect(201);
    const assetId = up.body.tickets[0].id as string;

    const file = await http()
      .get(`/v1/listings/${l.id}/tickets/${assetId}/file`)
      .set('Cookie', s.cookie)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(Buffer.compare(file.body as Buffer, png)).toBe(0);
    expect(file.headers['content-disposition']).toMatch(/attachment/);

    await http()
      .get(`/v1/listings/${l.id}/tickets/${assetId}/file`)
      .set('Cookie', other.cookie)
      .expect(404);
    await http()
      .delete(`/v1/listings/${l.id}/tickets/${assetId}`)
      .set('Cookie', other.cookie)
      .expect(404);
    const removed = await http()
      .delete(`/v1/listings/${l.id}/tickets/${assetId}`)
      .set('Cookie', s.cookie)
      .expect(200);
    expect(removed.body.tickets).toEqual([]);
    expect(t.tickets.keys().some((k) => k.endsWith(assetId))).toBe(false);
  });

  it(`limits new sellers to ${NEW_SELLER_ACTIVE_LISTING_LIMIT} active listings`, async () => {
    const s = await seller();
    const event = await createEvent(s.cookie);
    for (let i = 0; i < NEW_SELLER_ACTIVE_LISTING_LIMIT; i++)
      await publishedListing(s.cookie, event.id);
    const l = await draft(s.cookie, event.id);
    await upload(s.cookie, l.id, await ticketPng()).expect(201);
    const res = await http()
      .post(`/v1/listings/${l.id}/publish`)
      .set('Cookie', s.cookie)
      .expect(422);
    expect(res.body.errorCode).toBe('active_listing_limit');
  });

  it('validates auction timing against the event', async () => {
    const s = await seller();
    const event = await createEvent(s.cookie, { startsAt: inHours(48) });
    const auction = (auctionEndsAt: string) => ({
      eventId: event.id,
      type: 'auction',
      ticketCount: 1,
      ticketType: 'VIP',
      startPriceKobo: 1_000_000,
      reservePriceKobo: 1_500_000,
      minIncrementKobo: 50_000,
      auctionEndsAt,
    });

    let res = await http()
      .post('/v1/listings')
      .set('Cookie', s.cookie)
      .send(auction(inHours(47.5)))
      .expect(422);
    expect(res.body.errorCode).toBe('auction_ends_too_late');

    // A draft may end soon, but publishing needs at least an hour of bidding.
    res = await http()
      .post('/v1/listings')
      .set('Cookie', s.cookie)
      .send(auction(inHours(0.5)))
      .expect(201);
    const soon = res.body.id as string;
    await upload(s.cookie, soon, await ticketPng()).expect(201);
    res = await http().post(`/v1/listings/${soon}/publish`).set('Cookie', s.cookie).expect(422);
    expect(res.body.errorCode).toBe('auction_ends_too_soon');

    res = await http()
      .post('/v1/listings')
      .set('Cookie', s.cookie)
      .send(auction(inHours(24)))
      .expect(201);
    const ok = res.body.id as string;
    expect(res.body.reservePriceKobo).toBe(1_500_000);
    await upload(s.cookie, ok, await ticketPng()).expect(201);
    await http().post(`/v1/listings/${ok}/publish`).set('Cookie', s.cookie).expect(200);

    const pub = await http().get(`/v1/listings/${ok}`).expect(200);
    expect(pub.body).toMatchObject({
      type: 'auction',
      startPriceKobo: 1_000_000,
      hasReserve: true,
    });
    expect(pub.body).not.toHaveProperty('reservePriceKobo');
  });

  it("lists the seller's own listings", async () => {
    const s = await seller();
    const event = await createEvent(s.cookie);
    const a = await draft(s.cookie, event.id);
    const b = await publishedListing(s.cookie, event.id);
    const res = await http().get('/v1/me/listings').set('Cookie', s.cookie).expect(200);
    expect(res.body.map((l: SellerListingDto) => l.id).sort()).toEqual([a.id, b.id].sort());
  });
});
