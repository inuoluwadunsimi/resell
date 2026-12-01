import { createHmac, randomUUID } from 'node:crypto';
import { getDrizzleToken } from '@nestjs/drizzle';
import {
  auctionSchema,
  myBidListItemSchema,
  orderSchema,
  walletSchema,
  type AuctionDto,
} from '@resell/shared';
import { eq, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import request from 'supertest';
import { AuctionsService } from '../src/auctions/auctions.service.js';
import { bidFundings, listings, refunds } from '../src/db/schema/index.js';
import type { Database } from '../src/db/types.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { RefundsService } from '../src/payments/refunds.service.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { createTestApp, signInNewUser, type TestApp } from './app.js';
import { FakePaystack } from './fake-paystack.js';

const SECRET = 'sk_test_e2e_not_a_real_key';
const START = 1_000_000; // ₦10,000
const STEP = 100_000; // ₦1,000
/** Held for a bid: the bid plus the 3% buyer fee. */
const held = (bid: number) => bid + Math.floor((bid * 300 + 5_000) / 10_000);

describe('auctions', () => {
  let t: TestApp;
  let db: Database;
  let ledger: LedgerService;
  let auctions: AuctionsService;
  const paystack = new FakePaystack();
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(PaystackClient).useValue(paystack));
    db = t.app.get<Database>(getDrizzleToken());
    ledger = t.app.get(LedgerService);
    auctions = t.app.get(AuctionsService);
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  afterEach(async () => {
    paystack.reset();
    expect(await ledger.verifyIntegrity()).toEqual([]);
  });

  let seq = 0;

  async function credit(userId: string, amountKobo: number) {
    await ledger.post(db, {
      kind: 'order_refund',
      idempotencyKey: `test-credit:${randomUUID()}`,
      description: 'Test credit',
      lines: [
        { account: { system: 'paystack_balance' }, amountKobo },
        { account: { wallet: userId }, amountKobo: -amountKobo },
      ],
    });
  }

  async function bidder(walletKobo = 0) {
    const b = await signInNewUser(t);
    if (walletKobo) await credit(b.userId, walletKobo);
    return b;
  }

  async function auction(opts: { reserveKobo?: number } = {}) {
    const s = await signInNewUser(t);
    await db.execute(sql`
      insert into bank_accounts (user_id, bank_code, bank_name, account_number, account_name, paystack_recipient_code, is_default)
      values (${s.userId}, '058', 'GTBank', ${String(Date.now() + seq++).slice(-10)}, 'ADA SELLER', 'RCP_test', true)`);
    const event = (
      await http()
        .post('/v1/events')
        .set('Cookie', s.cookie)
        .send({
          name: `Burna Boy Live ${Date.now()} ${seq++}`,
          venue: 'Tafawa Balewa Square',
          city: 'Lagos',
          startsAt: new Date(Date.now() + 5 * 24 * 3_600_000).toISOString(),
          category: 'concert',
        })
        .expect(201)
    ).body as { id: string };
    const draft = await http()
      .post('/v1/listings')
      .set('Cookie', s.cookie)
      .send({
        eventId: event.id,
        type: 'auction',
        ticketCount: 1,
        ticketType: 'Regular',
        startPriceKobo: START,
        minIncrementKobo: STEP,
        reservePriceKobo: opts.reserveKobo,
        auctionEndsAt: new Date(Date.now() + 2 * 24 * 3_600_000).toISOString(),
      })
      .expect(201);
    const id = (draft.body as { id: string }).id;
    await http()
      .post(`/v1/listings/${id}/tickets`)
      .set('Cookie', s.cookie)
      .attach('file', await QRCode.toBuffer(`AUCTION-TIX-${randomUUID()}`), 'ticket.png')
      .expect(201);
    await http().post(`/v1/listings/${id}/publish`).set('Cookie', s.cookie).expect(200);
    return { id, seller: s };
  }

  const bid = (cookie: string, id: string, amountKobo: number, method = 'wallet') =>
    http().post(`/v1/listings/${id}/bids`).set('Cookie', cookie).send({ amountKobo, method });

  async function state(id: string, cookie?: string): Promise<AuctionDto> {
    const req = http().get(`/v1/listings/${id}/auction`);
    if (cookie) req.set('Cookie', cookie);
    return auctionSchema.parse((await req.expect(200)).body);
  }

  const balance = async (cookie: string) =>
    walletSchema.parse((await http().get('/v1/wallet').set('Cookie', cookie).expect(200)).body)
      .balanceKobo;

  const end = (id: string) =>
    db
      .update(listings)
      .set({ auctionEndsAt: new Date(Date.now() - 1000) })
      .where(eq(listings.id, id));

  function webhook(body: unknown) {
    const raw = JSON.stringify(body);
    return http()
      .post('/v1/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', createHmac('sha512', SECRET).update(raw).digest('hex'))
      .send(raw)
      .expect(200);
  }

  const pay = (reference: string) =>
    webhook({ event: 'charge.success', data: paystack.pay(reference) });

  const holds = async () => {
    const { rows } = await db.execute<{ balance: string }>(
      sql`select balance_kobo as balance from ledger_accounts where code = 'system:bid_holds'`,
    );
    return Number(rows[0]?.balance ?? 0);
  };

  describe('bidding', () => {
    it('holds the bid plus fee, and a raise only pays the difference', async () => {
      const { id } = await auction();
      const a = await bidder(5_000_000);
      const b = await bidder(5_000_000);

      const first = await bid(a.cookie, id, START).expect(201);
      expect(first.body.checkout).toBeNull();
      expect(await balance(a.cookie)).toBe(5_000_000 - held(START));

      let s = await state(id, a.cookie);
      expect(s).toMatchObject({
        status: 'open',
        currentBidKobo: START,
        minNextBidKobo: START + STEP,
        bidCount: 1,
        reserveMet: null,
      });
      expect(s.myBid).toMatchObject({ leading: true, amountKobo: START, heldKobo: held(START) });

      await bid(b.cookie, id, START + STEP).expect(201);
      s = await state(id, a.cookie);
      expect(s.myBid).toMatchObject({ leading: false, heldKobo: held(START) });
      expect(s.history.map((h) => [h.bidder, h.mine])).toEqual([
        ['Bidder 2', false],
        ['Bidder 1', true],
      ]);

      // Raising to ₦12,000 costs only the difference from what's already held.
      await bid(a.cookie, id, START + 2 * STEP).expect(201);
      expect(await balance(a.cookie)).toBe(5_000_000 - held(START + 2 * STEP));
      s = await state(id, a.cookie);
      expect(s.myBid).toMatchObject({ leading: true, heldKobo: held(START + 2 * STEP) });
      expect(s.myBid!.fundings).toHaveLength(2);

      const card = (await http().get(`/v1/listings/${id}`).expect(200)).body;
      expect(card).toMatchObject({ currentBidKobo: START + 2 * STEP, bidCount: 3 });
    });

    it('refuses low bids, own listings and short wallets', async () => {
      const { id, seller } = await auction();
      const a = await bidder(5_000_000);
      const low = await bid(a.cookie, id, START - 1).expect(422);
      expect(low.body).toMatchObject({ errorCode: 'bid_too_low', minNextBidKobo: START });
      expect((await bid(seller.cookie, id, START).expect(422)).body.errorCode).toBe('own_listing');

      await bid(a.cookie, id, START).expect(201);
      expect((await bid(a.cookie, id, START + STEP - 1).expect(422)).body.errorCode).toBe(
        'bid_too_low',
      );
      const poor = await bidder(100_000);
      expect((await bid(poor.cookie, id, START + STEP).expect(422)).body.errorCode).toBe(
        'insufficient_wallet_balance',
      );
      expect(await balance(poor.cookie)).toBe(100_000);
    });

    it("won't let the seller cancel once there are bids", async () => {
      const { id, seller } = await auction();
      await bid((await bidder(5_000_000)).cookie, id, START).expect(201);
      const res = await http()
        .post(`/v1/listings/${id}/cancel`)
        .set('Cookie', seller.cookie)
        .expect(422);
      expect(res.body.errorCode).toBe('listing_has_bids');
    });

    it('counts a Paystack bid once paid', async () => {
      const { id } = await auction();
      const a = await bidder();
      const res = await bid(a.cookie, id, START, 'paystack').expect(201);
      const reference = res.body.checkout.reference as string;
      expect(res.body.auction.currentBidKobo).toBeNull();
      expect(res.body.auction.myBid.pendingPayment).toMatchObject({
        amountKobo: held(START),
        bidKobo: START,
      });

      await pay(reference);
      const s = await state(id, a.cookie);
      expect(s.currentBidKobo).toBe(START);
      expect(s.myBid).toMatchObject({ leading: true, heldKobo: held(START), pendingPayment: null });
      expect(await holds()).toBeGreaterThanOrEqual(held(START));
    });

    it('refunds a Paystack payment that arrives after the bid was overtaken', async () => {
      const { id } = await auction();
      const slow = await bidder();
      const res = await bid(slow.cookie, id, START, 'paystack').expect(201);
      const fast = await bidder(5_000_000);
      await bid(fast.cookie, id, START + STEP).expect(201);

      await pay(res.body.checkout.reference);
      expect(paystack.refundFor(res.body.checkout.reference)).toMatchObject({
        amount: held(START),
        status: 'processed',
      });
      const s = await state(id, slow.cookie);
      expect(s.currentBidKobo).toBe(START + STEP);
      expect(s.myBid).toMatchObject({ amountKobo: 0, heldKobo: 0 });
      expect(s.myBid!.fundings[0]).toMatchObject({ status: 'refunded', refundStatus: 'processed' });
    });

    it('extends the auction when a bid lands in the last minutes', async () => {
      const { id } = await auction();
      const soon = new Date(Date.now() + 60_000);
      await db.update(listings).set({ auctionEndsAt: soon }).where(eq(listings.id, id));
      await bid((await bidder(5_000_000)).cookie, id, START).expect(201);
      const s = await state(id);
      expect(new Date(s.endsAt).getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
    });
  });

  describe('withdrawing', () => {
    it('lets an outbid bidder take their money back, but not the leader', async () => {
      const { id } = await auction();
      const a = await bidder(5_000_000);
      const b = await bidder();
      await bid(a.cookie, id, START).expect(201);
      const paid = await bid(b.cookie, id, START + STEP, 'paystack').expect(201);
      await pay(paid.body.checkout.reference);

      const lead = await http()
        .post(`/v1/listings/${id}/bids/withdraw`)
        .set('Cookie', b.cookie)
        .expect(422);
      expect(lead.body.errorCode).toBe('leading_bid_locked');

      await bid(a.cookie, id, START + 2 * STEP).expect(201);
      const out = await http()
        .post(`/v1/listings/${id}/bids/withdraw`)
        .set('Cookie', b.cookie)
        .expect(200);
      expect(out.body.myBid).toMatchObject({ status: 'withdrawn', heldKobo: 0 });
      // b paid by card, so the money goes back to the card.
      expect(paystack.refundFor(paid.body.checkout.reference)).toMatchObject({
        amount: held(START + STEP),
      });
      expect(await balance(b.cookie)).toBe(0);
    });
  });

  describe('closing', () => {
    it('sells to the highest bidder and refunds everyone else to their source', async () => {
      const { id, seller } = await auction();
      const walletLoser = await bidder(5_000_000);
      const cardLoser = await bidder();
      const winner = await bidder(5_000_000);
      await bid(walletLoser.cookie, id, START).expect(201);
      const card = await bid(cardLoser.cookie, id, START + STEP, 'paystack').expect(201);
      await pay(card.body.checkout.reference);
      await bid(winner.cookie, id, START + 2 * STEP).expect(201);
      const holdsBefore = await holds();

      await end(id);
      expect(await auctions.closeDue()).toBeGreaterThanOrEqual(1);

      const s = await state(id, winner.cookie);
      expect(s).toMatchObject({ status: 'ended', currentBidKobo: START + 2 * STEP });
      expect(s.myBid).toMatchObject({ status: 'won' });
      const order = orderSchema.parse(
        (
          await http()
            .get(`/v1/orders/${s.myBid!.orderId}`)
            .set('Cookie', winner.cookie)
            .expect(200)
        ).body,
      );
      expect(order).toMatchObject({
        status: 'paid',
        paymentMethod: 'auction',
        priceKobo: START + 2 * STEP,
        totalKobo: held(START + 2 * STEP),
      });
      expect(order.tickets).toHaveLength(1);
      await http()
        .get(`/v1/orders/${order.id}/tickets/${order.tickets[0]!.id}/file`)
        .set('Cookie', winner.cookie)
        .expect(200);

      expect(await balance(walletLoser.cookie)).toBe(5_000_000);
      expect(paystack.refundFor(card.body.checkout.reference)).toMatchObject({
        amount: held(START + STEP),
        status: 'processed',
      });
      // Everything this auction held has moved on: to escrow or back to bidders.
      expect(holdsBefore - (await holds())).toBe(
        held(START) + held(START + STEP) + held(START + 2 * STEP),
      );

      const mine = (await http().get('/v1/me/bids').set('Cookie', walletLoser.cookie).expect(200))
        .body as unknown[];
      expect(myBidListItemSchema.parse(mine[0]).myBid.status).toBe('lost');
      const sellerView = (
        await http().get(`/v1/listings/${id}`).set('Cookie', seller.cookie).expect(200)
      ).body;
      expect(sellerView.status).toBe('sold');
      expect(sellerView.sale).toMatchObject({ status: 'paid' });
    });

    it('expires an auction below its reserve and returns every bid', async () => {
      const { id } = await auction({ reserveKobo: START + 5 * STEP });
      const a = await bidder(5_000_000);
      await bid(a.cookie, id, START).expect(201);
      expect((await state(id)).reserveMet).toBe(false);

      await end(id);
      await auctions.closeDue();
      expect((await state(id, a.cookie)).myBid).toMatchObject({ status: 'lost', heldKobo: 0 });
      expect(
        ((await http().get(`/v1/listings/${id}`).expect(200)).body as { status: string }).status,
      ).toBe('expired');
      expect(await balance(a.cookie)).toBe(5_000_000);
    });

    it('expires an auction with no bids', async () => {
      const { id } = await auction();
      await end(id);
      await auctions.closeDue();
      expect((await state(id)).status).toBe('ended');
      expect(
        ((await http().get(`/v1/listings/${id}`).expect(200)).body as { status: string }).status,
      ).toBe('expired');
    });

    it('refunds a payment that completes after the auction closed', async () => {
      const { id } = await auction();
      const a = await bidder();
      const res = await bid(a.cookie, id, START, 'paystack').expect(201);
      await end(id);
      await auctions.closeDue();
      await pay(res.body.checkout.reference);
      expect(paystack.refundFor(res.body.checkout.reference)).toMatchObject({
        amount: held(START),
      });
      expect((await http().get(`/v1/listings/${id}`).expect(200)).body.status).toBe('expired');
    });

    it('puts a refund Paystack rejects into the wallet', async () => {
      const { id } = await auction();
      const a = await bidder();
      const res = await bid(a.cookie, id, START, 'paystack').expect(201);
      await pay(res.body.checkout.reference);
      await bid((await bidder(5_000_000)).cookie, id, START + STEP).expect(201);

      paystack.refundMode = 'failed';
      await http().post(`/v1/listings/${id}/bids/withdraw`).set('Cookie', a.cookie).expect(200);
      expect(await balance(a.cookie)).toBe(held(START));
    });

    it('retries a refund when Paystack is unreachable, without refunding twice', async () => {
      const { id } = await auction();
      const a = await bidder();
      const res = await bid(a.cookie, id, START, 'paystack').expect(201);
      await pay(res.body.checkout.reference);
      await bid((await bidder(5_000_000)).cookie, id, START + STEP).expect(201);

      paystack.refundMode = 'down';
      await http().post(`/v1/listings/${id}/bids/withdraw`).set('Cookie', a.cookie).expect(200);
      expect(paystack.refundFor(res.body.checkout.reference)).toBeNull();

      paystack.refundMode = 'pending';
      const [row] = await db
        .select()
        .from(refunds)
        .innerJoin(bidFundings, eq(bidFundings.refundId, refunds.id))
        .where(eq(refunds.status, 'pending'))
        .orderBy(sql`${refunds.createdAt} desc`)
        .limit(1);
      await db
        .update(refunds)
        .set({ updatedAt: new Date(Date.now() - 120_000) })
        .where(eq(refunds.id, row!.refunds.id));
      const service = t.app.get(RefundsService);
      await service.sweep();
      await service.sweep();
      expect(paystack.refunds.size).toBeGreaterThan(0);
      expect(
        [...paystack.refunds.values()].filter((r) => r.reference === row!.refunds.reference),
      ).toHaveLength(1);

      // Paystack confirms later by webhook.
      paystack.refunds.get(row!.refunds.reference)!.status = 'processed';
      await webhook({
        event: 'refund.processed',
        data: {
          status: 'processed',
          transaction_reference: res.body.checkout.reference,
          amount: String(held(START)),
        },
      });
      const [after] = await db.select().from(refunds).where(eq(refunds.id, row!.refunds.id));
      expect(after?.status).toBe('processed');
    });

    it('lapses an unfinished Paystack bid', async () => {
      const { id } = await auction();
      const a = await bidder();
      await bid(a.cookie, id, START, 'paystack').expect(201);
      await db
        .update(bidFundings)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(bidFundings.status, 'pending'));
      expect(await auctions.expirePendingFundings()).toBeGreaterThanOrEqual(1);
      expect((await state(id, a.cookie)).myBid?.pendingPayment).toBeNull();
    });
  });
});
