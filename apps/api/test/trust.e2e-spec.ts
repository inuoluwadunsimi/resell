import { createHmac, randomUUID } from 'node:crypto';
import { getDrizzleToken } from '@nestjs/drizzle';
import {
  adminDisputeSchema,
  adminSummarySchema,
  adminUserSchema,
  disputeSchema,
  orderSchema,
  publicListingSchema,
  sellerProfileSchema,
  walletSchema,
  type OrderDto,
} from '@resell/shared';
import { eq, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import request from 'supertest';
import { AuctionsService } from '../src/auctions/auctions.service.js';
import { events, orders, refunds, users } from '../src/db/schema/index.js';
import type { Database } from '../src/db/types.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { OrdersService } from '../src/orders/orders.service.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { createTestApp, signInNewUser, type TestApp } from './app.js';
import { FakePaystack } from './fake-paystack.js';

const SECRET = 'sk_test_e2e_not_a_real_key';
const PRICE = 2_500_000; // ₦25,000
const TOTAL = 2_575_000; // + 3% buyer fee
const HOUR = 3_600_000;

describe('disputes, ratings and admin', () => {
  let t: TestApp;
  let db: Database;
  let ledger: LedgerService;
  const paystack = new FakePaystack();
  const http = () => request(t.app.getHttpServer());
  let admin: { cookie: string; userId: string };

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(PaystackClient).useValue(paystack));
    db = t.app.get<Database>(getDrizzleToken());
    ledger = t.app.get(LedgerService);
    admin = await signInNewUser(t);
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.userId));
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  afterEach(async () => {
    paystack.reset();
    expect(await ledger.verifyIntegrity()).toEqual([]);
  });

  let seq = 0;
  const accountNumber = () => String(Date.now() * 10 + (seq++ % 10)).slice(-10);

  async function giveBankAccount(userId: string, number = accountNumber()) {
    await db.execute(sql`
      insert into bank_accounts (user_id, bank_code, bank_name, account_number, account_name, paystack_recipient_code, is_default)
      values (${userId}, '058', 'GTBank', ${number}, 'ADA USER', 'RCP_test', true)`);
    return number;
  }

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

  async function event(cookie: string): Promise<string> {
    return (
      (
        await http()
          .post('/v1/events')
          .set('Cookie', cookie)
          .send({
            name: `Davido Live ${Date.now()} ${seq++}`,
            venue: 'Eko Convention Centre',
            city: 'Lagos',
            startsAt: new Date(Date.now() + 10 * 24 * HOUR).toISOString(),
            category: 'concert',
          })
          .expect(201)
      ).body as { id: string }
    ).id;
  }

  async function publish(cookie: string, body: object): Promise<string> {
    const id = (
      (await http().post('/v1/listings').set('Cookie', cookie).send(body).expect(201)).body as {
        id: string;
      }
    ).id;
    await http()
      .post(`/v1/listings/${id}/tickets`)
      .set('Cookie', cookie)
      .attach('file', await QRCode.toBuffer(`TRUST-TIX-${randomUUID()}`), 'ticket.png')
      .expect(201);
    await http().post(`/v1/listings/${id}/publish`).set('Cookie', cookie).expect(200);
    return id;
  }

  async function seller() {
    const s = await signInNewUser(t);
    await giveBankAccount(s.userId);
    return s;
  }

  async function fixedListing(s: { cookie: string }) {
    const eventId = await event(s.cookie);
    const id = await publish(s.cookie, {
      eventId,
      type: 'fixed',
      ticketCount: 1,
      ticketType: 'VIP',
      priceKobo: PRICE,
    });
    return { id, eventId };
  }

  function webhook(body: unknown) {
    const raw = JSON.stringify(body);
    return http()
      .post('/v1/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', createHmac('sha512', SECRET).update(raw).digest('hex'))
      .send(raw);
  }

  /** A paid order: seller, buyer and the order id. */
  async function sold(method: 'wallet' | 'paystack' = 'wallet') {
    const s = await seller();
    const { id: listingId, eventId } = await fixedListing(s);
    const b = await signInNewUser(t);
    if (method === 'wallet') await credit(b.userId, TOTAL);
    const res = await http()
      .post(`/v1/listings/${listingId}/orders`)
      .set('Cookie', b.cookie)
      .send({ method })
      .expect(201);
    const body = res.body as { order: OrderDto; checkout: { reference: string } | null };
    if (method === 'paystack') {
      await webhook({
        event: 'charge.success',
        data: paystack.pay(body.checkout!.reference),
      }).expect(200);
    }
    return { s, b, orderId: body.order.id, listingId, eventId };
  }

  const order = async (cookie: string, id: string) =>
    orderSchema.parse(
      (await http().get(`/v1/orders/${id}`).set('Cookie', cookie).expect(200)).body,
    );

  const balance = async (cookie: string) =>
    walletSchema.parse((await http().get('/v1/wallet').set('Cookie', cookie).expect(200)).body)
      .balanceKobo;

  const openDispute = (cookie: string, orderId: string, reason = 'not_admitted') =>
    http()
      .post(`/v1/orders/${orderId}/dispute`)
      .set('Cookie', cookie)
      .send({ reason, message: 'The gate scanner said this ticket was already used.' });

  const disputeIdOf = async (orderId: string) =>
    (await db.execute<{ id: string }>(sql`select id from disputes where order_id = ${orderId}`))
      .rows[0]!.id;

  const resolve = (disputeId: string, outcome: string) =>
    http()
      .post(`/v1/admin/disputes/${disputeId}/resolve`)
      .set('Cookie', admin.cookie)
      .send({ outcome, note: 'Checked the ticket files and the gate photo.' });

  /** Pretends the event happened `hoursAgo` hours ago, moving the order's release with it. */
  async function eventStarted(eventId: string, orderId: string, hoursAgo: number) {
    const startsAt = new Date(Date.now() - hoursAgo * HOUR);
    await db.update(events).set({ startsAt }).where(eq(events.id, eventId));
    await db
      .update(orders)
      .set({ releaseAt: new Date(startsAt.getTime() + 24 * HOUR) })
      .where(eq(orders.id, orderId));
  }

  describe('disputes', () => {
    it('lets the buyer open one dispute, visible to both sides only', async () => {
      const { s, b, orderId } = await sold();
      expect((await order(b.cookie, orderId)).canDispute).toBe(true);

      const opened = disputeSchema.parse((await openDispute(b.cookie, orderId).expect(201)).body);
      expect(opened).toMatchObject({
        status: 'open',
        reason: 'not_admitted',
        viewerParty: 'buyer',
      });
      expect(opened.messages).toEqual([
        expect.objectContaining({ party: 'buyer', mine: true, attachment: null }),
      ]);

      const asBuyer = await order(b.cookie, orderId);
      expect(asBuyer.canDispute).toBe(false);
      expect(asBuyer.dispute).toMatchObject({ status: 'open', outcome: null });
      expect((await order(s.cookie, orderId)).dispute).toMatchObject({ status: 'open' });

      const sellerView = disputeSchema.parse(
        (await http().get(`/v1/orders/${orderId}/dispute`).set('Cookie', s.cookie).expect(200))
          .body,
      );
      expect(sellerView.viewerParty).toBe('seller');
      expect(sellerView.messages[0]!.mine).toBe(false);

      const stranger = await signInNewUser(t);
      await http().get(`/v1/orders/${orderId}/dispute`).set('Cookie', stranger.cookie).expect(404);
      await openDispute(s.cookie, orderId).expect(404);
      expect((await openDispute(b.cookie, orderId).expect(409)).body.errorCode).toBe(
        'dispute_exists',
      );
    });

    it('takes messages with photo evidence and refuses other files', async () => {
      const { s, b, orderId } = await sold();
      await openDispute(b.cookie, orderId).expect(201);

      const photo = await QRCode.toBuffer('gate-photo');
      const res = await http()
        .post(`/v1/orders/${orderId}/dispute/messages`)
        .set('Cookie', s.cookie)
        .field('message', 'The ticket was valid when I sent it.')
        .attach('file', photo, 'proof.png')
        .expect(201);
      const dispute = disputeSchema.parse(res.body);
      const last = dispute.messages.at(-1)!;
      expect(last).toMatchObject({
        party: 'seller',
        mine: true,
        attachment: { name: 'proof.png', contentType: 'image/png', sizeBytes: photo.length },
      });

      const file = await http()
        .get(`/v1/orders/${orderId}/dispute/messages/${last.id}/attachment`)
        .set('Cookie', b.cookie)
        .expect(200);
      expect(Buffer.compare(file.body as Buffer, photo)).toBe(0);

      const bad = await http()
        .post(`/v1/orders/${orderId}/dispute/messages`)
        .set('Cookie', b.cookie)
        .field('message', 'Here is a script')
        .attach('file', Buffer.from('#!/bin/sh\necho hi\n'), 'x.sh')
        .expect(422);
      expect(bad.body.errorCode).toBe('unsupported_file');
    });

    it('holds escrow while open, then releases it when the admin sides with the seller', async () => {
      const { s, b, orderId, eventId } = await sold();
      await openDispute(b.cookie, orderId).expect(201);
      await eventStarted(eventId, orderId, 30); // release was due 6 hours ago

      await t.app.get(OrdersService).releaseDue();
      expect((await order(s.cookie, orderId)).status).toBe('paid');

      const decided = adminDisputeSchema.parse(
        (await resolve(await disputeIdOf(orderId), 'release_seller').expect(201)).body,
      );
      expect(decided).toMatchObject({ status: 'resolved', outcome: 'release_seller' });
      expect(decided.messages.at(-1)).toMatchObject({ party: 'admin' });

      await t.app.get(OrdersService).releaseDue();
      expect((await order(s.cookie, orderId)).status).toBe('completed');
      // Decided disputes are closed to the parties.
      await http()
        .post(`/v1/orders/${orderId}/dispute/messages`)
        .set('Cookie', b.cookie)
        .field('message', 'But wait')
        .expect(422);
    });

    it('refunds a wallet payment to the wallet and takes the tickets back', async () => {
      const { b, orderId } = await sold('wallet');
      const ticketId = (await order(b.cookie, orderId)).tickets[0]!.id;
      await openDispute(b.cookie, orderId).expect(201);
      expect(await balance(b.cookie)).toBe(0);

      await resolve(await disputeIdOf(orderId), 'refund_buyer').expect(201);

      expect(await balance(b.cookie)).toBe(TOTAL);
      const o = await order(b.cookie, orderId);
      expect(o).toMatchObject({ status: 'refunded', tickets: [], canDispute: false });
      expect(o.dispute).toMatchObject({ status: 'resolved', outcome: 'refund_buyer' });
      expect(o.refundedAt).not.toBeNull();
      await http()
        .get(`/v1/orders/${orderId}/tickets/${ticketId}/file`)
        .set('Cookie', b.cookie)
        .expect(404);
      // Never twice.
      expect(
        (await resolve(await disputeIdOf(orderId), 'refund_buyer').expect(409)).body.errorCode,
      ).toBe('dispute_closed');
    });

    it('refunds a card payment to the card', async () => {
      const { b, orderId } = await sold('paystack');
      await openDispute(b.cookie, orderId, 'invalid_ticket').expect(201);
      await resolve(await disputeIdOf(orderId), 'refund_buyer').expect(201);

      const [payment] = (
        await db.execute<{ reference: string }>(
          sql`select reference from payments where order_id = ${orderId}`,
        )
      ).rows;
      expect(paystack.refundFor(payment!.reference)).toMatchObject({ amount: TOTAL });
      const [refund] = await db.select().from(refunds).where(eq(refunds.userId, b.userId));
      expect(refund).toMatchObject({ status: 'processed', amountKobo: TOTAL });
      expect(await balance(b.cookie)).toBe(0);
      expect((await order(b.cookie, orderId)).status).toBe('refunded');
    });

    it('refunds an auction win to each source: card bids to the card, wallet bids to the wallet', async () => {
      const s = await seller();
      const eventId = await event(s.cookie);
      const listingId = await publish(s.cookie, {
        eventId,
        type: 'auction',
        ticketCount: 1,
        ticketType: 'Regular',
        startPriceKobo: 1_000_000,
        minIncrementKobo: 100_000,
        auctionEndsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
      });
      const b = await signInNewUser(t);
      await credit(b.userId, 1_030_000);
      const bid = (amountKobo: number, method: string) =>
        http()
          .post(`/v1/listings/${listingId}/bids`)
          .set('Cookie', b.cookie)
          .send({ amountKobo, method });
      await bid(1_000_000, 'wallet').expect(201); // holds ₦10,300 from the wallet
      const raise = (await bid(1_500_000, 'paystack').expect(201)).body as {
        checkout: { reference: string };
      };
      await webhook({
        event: 'charge.success',
        data: paystack.pay(raise.checkout.reference),
      }).expect(200);
      await db.execute(
        sql`update listings set auction_ends_at = now() - interval '1 second' where id = ${listingId}`,
      );
      await t.app.get(AuctionsService).closeDue();
      const [{ id: orderId } = { id: '' }] = (
        await db.execute<{ id: string }>(sql`select id from orders where listing_id = ${listingId}`)
      ).rows;
      expect(await balance(b.cookie)).toBe(0);

      await openDispute(b.cookie, orderId).expect(201);
      await resolve(await disputeIdOf(orderId), 'refund_buyer').expect(201);

      expect(await balance(b.cookie)).toBe(1_030_000);
      expect(paystack.refundFor(raise.checkout.reference)).toMatchObject({
        amount: 1_545_000 - 1_030_000,
      });
      expect((await order(b.cookie, orderId)).status).toBe('refunded');
    });

    it('closes once the seller has been paid', async () => {
      const { b, orderId, eventId } = await sold();
      await eventStarted(eventId, orderId, 30);
      await t.app.get(OrdersService).releaseDue();
      expect((await order(b.cookie, orderId)).canDispute).toBe(false);
      expect((await openDispute(b.cookie, orderId).expect(422)).body.errorCode).toBe(
        'dispute_window_closed',
      );
    });
  });

  describe('ratings', () => {
    it('lets the buyer rate the seller once, after the event starts', async () => {
      const { s, b, orderId, eventId } = await sold();
      const rate = (score: number) =>
        http()
          .post(`/v1/orders/${orderId}/rating`)
          .set('Cookie', b.cookie)
          .send({ score, comment: 'Smooth entry, thanks!' });

      expect((await order(b.cookie, orderId)).canRate).toBe(false);
      expect((await rate(5).expect(422)).body.errorCode).toBe('rating_not_open');

      await eventStarted(eventId, orderId, 2);
      expect((await order(b.cookie, orderId)).canRate).toBe(true);
      await http()
        .post(`/v1/orders/${orderId}/rating`)
        .set('Cookie', s.cookie)
        .send({ score: 5 })
        .expect(404);
      await rate(9).expect(400);
      await rate(4).expect(204);
      expect((await rate(5).expect(409)).body.errorCode).toBe('already_rated');

      const o = await order(b.cookie, orderId);
      expect(o).toMatchObject({ canRate: false, rating: { score: 4 } });

      const profile = sellerProfileSchema.parse(
        (await http().get(`/v1/sellers/${s.userId}`).expect(200)).body,
      );
      expect(profile.stats).toEqual({ rating: 4, ratingCount: 1, salesCount: 0 });
      expect(profile.reviews).toEqual([
        expect.objectContaining({ score: 4, comment: 'Smooth entry, thanks!' }),
      ]);

      // Shows on the seller's other listings.
      const { id: other } = await fixedListing(s);
      const listing = publicListingSchema.parse(
        (await http().get(`/v1/listings/${other}`).expect(200)).body,
      );
      expect(listing.seller).toMatchObject({ rating: 4, ratingCount: 1 });
    });
  });

  describe('linked accounts', () => {
    it("stops a seller's second account from bidding on or buying their listings", async () => {
      const s = await signInNewUser(t);
      const shared = await giveBankAccount(s.userId);
      const { id: fixed } = await fixedListing(s);
      const eventId = await event(s.cookie);
      const auction = await publish(s.cookie, {
        eventId,
        type: 'auction',
        ticketCount: 1,
        ticketType: 'Regular',
        startPriceKobo: 1_000_000,
        minIncrementKobo: 100_000,
        auctionEndsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
      });
      const alt = await signInNewUser(t);
      await giveBankAccount(alt.userId, shared);
      await credit(alt.userId, 5_000_000);

      const bid = await http()
        .post(`/v1/listings/${auction}/bids`)
        .set('Cookie', alt.cookie)
        .send({ amountKobo: 1_000_000, method: 'wallet' })
        .expect(422);
      expect(bid.body.errorCode).toBe('linked_account');
      const buy = await http()
        .post(`/v1/listings/${fixed}/orders`)
        .set('Cookie', alt.cookie)
        .send({ method: 'wallet' })
        .expect(422);
      expect(buy.body.errorCode).toBe('linked_account');
      expect(await balance(alt.cookie)).toBe(5_000_000);
    });
  });

  describe('admin', () => {
    it('is closed to everyone else', async () => {
      const u = await signInNewUser(t);
      await http().get('/v1/admin/summary').set('Cookie', u.cookie).expect(403);
      await http().get('/v1/admin/summary').expect(401);
      const summary = adminSummarySchema.parse(
        (await http().get('/v1/admin/summary').set('Cookie', admin.cookie).expect(200)).body,
      );
      expect(summary.balances).toHaveProperty('escrow');
    });

    it('lists open disputes with strikes against each side', async () => {
      const { b, s, orderId } = await sold();
      await openDispute(b.cookie, orderId).expect(201);
      const list = (
        await http().get('/v1/admin/disputes?status=open').set('Cookie', admin.cookie).expect(200)
      ).body as { orderId: string; seller: { id: string; strikes: number } }[];
      expect(list.find((d) => d.orderId === orderId)).toMatchObject({
        seller: { id: s.userId, strikes: 0 },
      });
      const detail = adminDisputeSchema.parse(
        (
          await http()
            .get(`/v1/admin/disputes/${await disputeIdOf(orderId)}`)
            .set('Cookie', admin.cookie)
            .expect(200)
        ).body,
      );
      expect(detail.tickets).toHaveLength(1);
      await http()
        .get(`/v1/admin/disputes/${detail.id}/tickets/${detail.tickets[0]!.id}/file`)
        .set('Cookie', admin.cookie)
        .expect(200);

      await resolve(detail.id, 'refund_buyer').expect(201);
      const user = adminUserSchema.parse(
        (await http().get(`/v1/admin/users/${s.userId}`).set('Cookie', admin.cookie).expect(200))
          .body,
      );
      expect(user.strikes).toBe(1);
    });

    it('suspends a seller: signed out, listings down, bidders refunded, payouts held', async () => {
      const { s, orderId, eventId } = await sold();
      const { id: live } = await fixedListing(s);
      const auctionEvent = await event(s.cookie);
      const auction = await publish(s.cookie, {
        eventId: auctionEvent,
        type: 'auction',
        ticketCount: 1,
        ticketType: 'Regular',
        startPriceKobo: 1_000_000,
        minIncrementKobo: 100_000,
        auctionEndsAt: new Date(Date.now() + 2 * 24 * HOUR).toISOString(),
      });
      const bidder = await signInNewUser(t);
      await credit(bidder.userId, 1_030_000);
      await http()
        .post(`/v1/listings/${auction}/bids`)
        .set('Cookie', bidder.cookie)
        .send({ amountKobo: 1_000_000, method: 'wallet' })
        .expect(201);
      expect(await balance(bidder.cookie)).toBe(0);

      const res = await http()
        .post(`/v1/admin/users/${s.userId}/suspend`)
        .set('Cookie', admin.cookie)
        .send({ reason: 'Sold the same ticket twice' })
        .expect(201);
      expect(adminUserSchema.parse(res.body)).toMatchObject({
        status: 'suspended',
        suspendedReason: 'Sold the same ticket twice',
      });

      await http().get('/v1/me').set('Cookie', s.cookie).expect(401);
      await http().get(`/v1/listings/${live}`).expect(404);
      await http().get(`/v1/listings/${auction}`).expect(404);
      expect(await balance(bidder.cookie)).toBe(1_030_000);
      await http().get(`/v1/sellers/${s.userId}`).expect(404);

      await eventStarted(eventId, orderId, 30);
      await t.app.get(OrdersService).releaseDue();
      const status = async () =>
        (await db.select({ s: orders.status }).from(orders).where(eq(orders.id, orderId)))[0]!.s;
      expect(await status()).toBe('paid');

      await http()
        .post(`/v1/admin/users/${s.userId}/reinstate`)
        .set('Cookie', admin.cookie)
        .expect(201);
      await t.app.get(OrdersService).releaseDue();
      expect(await status()).toBe('completed');
    });

    it('sends a refund Paystack is stuck on to the wallet', async () => {
      const { b, orderId } = await sold('paystack');
      await openDispute(b.cookie, orderId).expect(201);
      paystack.refundMode = 'needs-attention';
      await resolve(await disputeIdOf(orderId), 'refund_buyer').expect(201);

      const stuck = (await http().get('/v1/admin/refunds').set('Cookie', admin.cookie).expect(200))
        .body as { id: string; userId: string; status: string }[];
      const mine = stuck.find((r) => r.userId === b.userId)!;
      expect(mine.status).toBe('needs_review');

      await http()
        .post(`/v1/admin/refunds/${mine.id}/review`)
        .set('Cookie', admin.cookie)
        .send({ action: 'to_wallet' })
        .expect(204);
      expect(await balance(b.cookie)).toBe(TOTAL);
      await http()
        .post(`/v1/admin/refunds/${mine.id}/review`)
        .set('Cookie', admin.cookie)
        .send({ action: 'to_wallet' })
        .expect(409);
    });
  });
});
