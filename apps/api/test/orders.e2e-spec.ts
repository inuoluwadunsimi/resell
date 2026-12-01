import { createHmac, randomUUID } from 'node:crypto';
import { getDrizzleToken } from '@nestjs/drizzle';
import {
  orderSchema,
  sellerListingSchema,
  walletSchema,
  type EventDto,
  type OrderDto,
} from '@resell/shared';
import { eq, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import request from 'supertest';
import { UpstreamError } from '../src/common/http.js';
import { orders, payments, payouts } from '../src/db/schema/index.js';
import type { Database } from '../src/db/types.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { OrdersService } from '../src/orders/orders.service.js';
import type { PaystackTransaction, PaystackTransfer } from '../src/paystack/paystack.client.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { PayoutsService } from '../src/payments/payouts.service.js';
import { createTestApp, signInNewUser, type TestApp } from './app.js';

const SECRET = 'sk_test_e2e_not_a_real_key';
const PRICE = 2_500_000; // ₦25,000
const TOTAL = 2_575_000; // + 3% buyer fee
const PAYOUT = 2_375_000; // - 5% seller fee

type TransferMode = 'success' | 'pending' | 'failed' | 'otp' | 'down';

class FakePaystack {
  transactions = new Map<string, PaystackTransaction>();
  transfers = new Map<string, PaystackTransfer>();
  initDown = false;
  transferMode: TransferMode = 'success';

  async initializeTransaction(input: { amountKobo: number; reference: string }) {
    if (this.initDown) throw new UpstreamError('paystack', 503, null);
    this.transactions.set(input.reference, {
      id: this.transactions.size + 1,
      status: 'ongoing',
      reference: input.reference,
      amount: input.amountKobo,
      currency: 'NGN',
      fees: null,
      channel: null,
      paid_at: null,
      gateway_response: null,
    });
    return { authorizationUrl: `https://checkout.paystack.com/${input.reference}` };
  }

  async verifyTransaction(reference: string) {
    return this.transactions.get(reference) ?? null;
  }

  async listSuccessfulTransactions() {
    return [];
  }

  pay(reference: string) {
    const trx = this.transactions.get(reference)!;
    Object.assign(trx, { status: 'success', fees: 20_000, paid_at: new Date().toISOString() });
    return trx;
  }

  async initiateTransfer(input: { amountKobo: number; reference: string }) {
    if (this.transferMode === 'down') throw new UpstreamError('paystack', 0, 'timeout');
    const status = this.transferMode;
    const transfer: PaystackTransfer = {
      reference: input.reference,
      amount: input.amountKobo,
      status,
      transfer_code: `TRF_${this.transfers.size + 1}`,
      fee_charged: status === 'success' ? 2_500 : null,
    };
    this.transfers.set(input.reference, transfer);
    return { ...transfer };
  }

  async verifyTransfer(reference: string) {
    const t = this.transfers.get(reference);
    return t ? { ...t } : null;
  }
}

describe('orders, escrow and payouts', () => {
  let t: TestApp;
  let db: Database;
  let ledger: LedgerService;
  const paystack = new FakePaystack();
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(PaystackClient).useValue(paystack));
    db = t.app.get<Database>(getDrizzleToken());
    ledger = t.app.get(LedgerService);
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  afterEach(() => {
    paystack.transferMode = 'success';
    paystack.initDown = false;
  });

  let seq = 0;

  async function giveBankAccount(userId: string): Promise<string> {
    const { rows } = await db.execute<{ id: string }>(sql`
      insert into bank_accounts (user_id, bank_code, bank_name, account_number, account_name, paystack_recipient_code, is_default)
      values (${userId}, '058', 'GTBank', ${String(Date.now() + seq++).slice(-10)}, 'ADA SELLER', 'RCP_test', true)
      returning id`);
    return rows[0]!.id;
  }

  /** Credits a wallet without a top-up (e.g. past sale earnings), so it's withdrawable. */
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

  async function seller() {
    const s = await signInNewUser(t);
    await giveBankAccount(s.userId);
    return s;
  }

  async function listing(cookie: string): Promise<{ id: string; event: EventDto }> {
    const event = (
      await http()
        .post('/v1/events')
        .set('Cookie', cookie)
        .send({
          name: `Wizkid Live ${Date.now()} ${seq++}`,
          venue: 'Eko Hotel',
          city: 'Lagos',
          startsAt: new Date(Date.now() + 10 * 24 * 3_600_000).toISOString(),
          category: 'concert',
        })
        .expect(201)
    ).body as EventDto;
    const draft = await http()
      .post('/v1/listings')
      .set('Cookie', cookie)
      .send({
        eventId: event.id,
        type: 'fixed',
        ticketCount: 1,
        ticketType: 'VIP',
        priceKobo: PRICE,
      })
      .expect(201);
    const id = (draft.body as { id: string }).id;
    await http()
      .post(`/v1/listings/${id}/tickets`)
      .set('Cookie', cookie)
      .attach('file', await QRCode.toBuffer(`ORDER-TIX-${randomUUID()}`), 'ticket.png')
      .expect(201);
    await http().post(`/v1/listings/${id}/publish`).set('Cookie', cookie).expect(200);
    return { id, event };
  }

  const buy = (cookie: string, listingId: string, method: 'wallet' | 'paystack') =>
    http().post(`/v1/listings/${listingId}/orders`).set('Cookie', cookie).send({ method });

  async function wallet(cookie: string) {
    return walletSchema.parse(
      (await http().get('/v1/wallet').set('Cookie', cookie).expect(200)).body,
    );
  }

  async function order(cookie: string, id: string): Promise<OrderDto> {
    return orderSchema.parse(
      (await http().get(`/v1/orders/${id}`).set('Cookie', cookie).expect(200)).body,
    );
  }

  const listingStatus = async (id: string) =>
    ((await http().get(`/v1/listings/${id}`).expect(200)).body as { status: string }).status;

  function webhook(body: unknown) {
    const raw = JSON.stringify(body);
    return http()
      .post('/v1/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', createHmac('sha512', SECRET).update(raw).digest('hex'))
      .send(raw);
  }

  describe('buying with the wallet', () => {
    it('pays at once, holds the money in escrow and releases the tickets', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      await credit(b.userId, 3_000_000);

      const res = await buy(b.cookie, id, 'wallet').expect(201);
      const placed = orderSchema.parse(res.body.order);
      expect(res.body.checkout).toBeNull();
      expect(placed).toMatchObject({
        status: 'paid',
        role: 'buyer',
        priceKobo: PRICE,
        buyerFeeKobo: TOTAL - PRICE,
        totalKobo: TOTAL,
        sellerPayoutKobo: null,
      });
      expect(placed.tickets).toHaveLength(1);
      expect(new Date(placed.releaseAt!).getTime()).toBeGreaterThan(
        Date.now() + 10 * 24 * 3_600_000,
      );

      expect((await wallet(b.cookie)).balanceKobo).toBe(3_000_000 - TOTAL);
      expect((await wallet(b.cookie)).entries[0]).toMatchObject({
        kind: 'order_payment',
        amountKobo: -TOTAL,
      });
      expect(await listingStatus(id)).toBe('sold');

      // The buyer can download the ticket; nobody else can.
      const file = await http()
        .get(`/v1/orders/${placed.id}/tickets/${placed.tickets[0]!.id}/file`)
        .set('Cookie', b.cookie)
        .expect(200);
      expect(file.headers['content-disposition']).toContain('attachment');
      const other = await signInNewUser(t);
      await http()
        .get(`/v1/orders/${placed.id}/tickets/${placed.tickets[0]!.id}/file`)
        .set('Cookie', other.cookie)
        .expect(404);
      await http().get(`/v1/orders/${placed.id}`).set('Cookie', other.cookie).expect(404);
      const [row] = await db.select().from(orders).where(eq(orders.id, placed.id));
      expect(row!.ticketsFirstViewedAt).toBeInstanceOf(Date);

      // The seller sees the sale and what they'll be paid, and can't cancel any more.
      const sellerView = await order(s.cookie, placed.id);
      expect(sellerView).toMatchObject({ role: 'seller', sellerPayoutKobo: PAYOUT, tickets: [] });
      const mine = sellerListingSchema.parse(
        (await http().get(`/v1/listings/${id}`).set('Cookie', s.cookie).expect(200)).body,
      );
      expect(mine.sale).toMatchObject({ status: 'paid', sellerPayoutKobo: PAYOUT });
      await http().post(`/v1/listings/${id}/cancel`).set('Cookie', s.cookie).expect(422);

      // Sold is sold.
      await credit(other.userId, 3_000_000);
      const again = await buy(other.cookie, id, 'wallet').expect(409);
      expect(again.body.errorCode).toBe('listing_unavailable');

      // Listed in the buyer's purchases.
      const purchases = (await http().get('/v1/me/orders').set('Cookie', b.cookie).expect(200))
        .body as OrderDto[];
      expect(purchases.map((o) => o.id)).toEqual([placed.id]);
    });

    it('refuses when the wallet is short, leaving nothing behind', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      await credit(b.userId, TOTAL - 1);
      const res = await buy(b.cookie, id, 'wallet').expect(422);
      expect(res.body.errorCode).toBe('insufficient_wallet_balance');
      expect(await listingStatus(id)).toBe('active');
      expect((await wallet(b.cookie)).balanceKobo).toBe(TOTAL - 1);
      expect(await db.select().from(orders).where(eq(orders.buyerId, b.userId))).toEqual([]);
    });

    it('refuses buying your own listing', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const res = await buy(s.cookie, id, 'wallet').expect(422);
      expect(res.body.errorCode).toBe('own_listing');
    });

    it('sells to exactly one of two simultaneous buyers', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const [a, b] = await Promise.all([signInNewUser(t), signInNewUser(t)]);
      await credit(a.userId, TOTAL);
      await credit(b.userId, TOTAL);
      const results = await Promise.all([buy(a.cookie, id, 'wallet'), buy(b.cookie, id, 'wallet')]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const balances = [(await wallet(a.cookie)).balanceKobo, (await wallet(b.cookie)).balanceKobo];
      expect(balances.sort()).toEqual([0, TOTAL]);
    });
  });

  describe('buying through Paystack', () => {
    it('reserves the listing while the buyer pays, then sells it', async () => {
      const s = await seller();
      const { id, event } = await listing(s.cookie);
      const b = await signInNewUser(t);

      const res = await buy(b.cookie, id, 'paystack').expect(201);
      const placed = orderSchema.parse(res.body.order);
      const { reference, authorizationUrl } = res.body.checkout as {
        reference: string;
        authorizationUrl: string;
      };
      expect(placed).toMatchObject({ status: 'awaiting_payment', tickets: [] });
      expect(authorizationUrl).toContain(reference);
      expect(await listingStatus(id)).toBe('reserved');
      const detail = await http().get(`/v1/events/${event.slug}`).expect(200);
      expect(detail.body.listings).toEqual([]);

      // Another buyer is turned away; the same buyer resumes their checkout.
      const other = await signInNewUser(t);
      expect((await buy(other.cookie, id, 'paystack').expect(409)).body.errorCode).toBe(
        'listing_reserved',
      );
      const resumed = await buy(b.cookie, id, 'paystack').expect(201);
      expect(resumed.body.checkout.reference).toBe(reference);
      expect(resumed.body.order.id).toBe(placed.id);

      // No tickets before payment.
      const asset = (await http().get(`/v1/listings/${id}`).set('Cookie', s.cookie).expect(200))
        .body.tickets[0].id as string;
      await http()
        .get(`/v1/orders/${placed.id}/tickets/${asset}/file`)
        .set('Cookie', b.cookie)
        .expect(404);

      await webhook({ event: 'charge.success', data: paystack.pay(reference) }).expect(200);
      const paid = await order(b.cookie, placed.id);
      expect(paid.status).toBe('paid');
      expect(paid.tickets).toHaveLength(1);
      expect(await listingStatus(id)).toBe('sold');
      // The payment went to escrow, not the buyer's wallet.
      expect((await wallet(b.cookie)).balanceKobo).toBe(0);
      const payment = await http().get(`/v1/payments/${reference}`).set('Cookie', b.cookie);
      expect(payment.body).toMatchObject({ purpose: 'order', orderId: placed.id });
    });

    it('lets the buyer cancel before paying', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      const placed = (await buy(b.cookie, id, 'paystack').expect(201)).body.order as OrderDto;
      const res = await http().post(`/v1/orders/${placed.id}/cancel`).set('Cookie', b.cookie);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('cancelled');
      expect(await listingStatus(id)).toBe('active');
    });

    it('gives the listing back when Paystack is down', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      paystack.initDown = true;
      expect((await buy(b.cookie, id, 'paystack').expect(502)).body.errorCode).toBe(
        'paystack_unavailable',
      );
      expect(await listingStatus(id)).toBe('active');
    });

    it('expires unpaid orders; a late payment revives the order if the listing is still free', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      const res = await buy(b.cookie, id, 'paystack').expect(201);
      const placed = res.body.order as OrderDto;
      await db
        .update(orders)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(orders.id, placed.id));

      expect(await t.app.get(OrdersService).expireUnpaid()).toBeGreaterThanOrEqual(1);
      expect((await order(b.cookie, placed.id)).status).toBe('cancelled');
      expect(await listingStatus(id)).toBe('active');

      await webhook({ event: 'charge.success', data: paystack.pay(res.body.checkout.reference) });
      expect((await order(b.cookie, placed.id)).status).toBe('paid');
      expect(await listingStatus(id)).toBe('sold');
    });

    it('credits a late payment to the wallet when someone else bought the listing meanwhile', async () => {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const slow = await signInNewUser(t);
      const res = await buy(slow.cookie, id, 'paystack').expect(201);
      await db
        .update(orders)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(orders.id, res.body.order.id));
      await t.app.get(OrdersService).expireUnpaid();

      const fast = await signInNewUser(t);
      await credit(fast.userId, TOTAL);
      await buy(fast.cookie, id, 'wallet').expect(201);

      await webhook({ event: 'charge.success', data: paystack.pay(res.body.checkout.reference) });
      expect((await order(slow.cookie, res.body.order.id)).status).toBe('cancelled');
      const w = await wallet(slow.cookie);
      expect(w.balanceKobo).toBe(TOTAL);
      expect(w.entries[0]).toMatchObject({ kind: 'order_refund', amountKobo: TOTAL });
    });
  });

  describe('escrow release and payouts', () => {
    async function soldOrder() {
      const s = await seller();
      const { id } = await listing(s.cookie);
      const b = await signInNewUser(t);
      await credit(b.userId, TOTAL);
      const placed = (await buy(b.cookie, id, 'wallet').expect(201)).body.order as OrderDto;
      await db
        .update(orders)
        .set({ releaseAt: new Date(Date.now() - 1000) })
        .where(eq(orders.id, placed.id));
      return { s, b, orderId: placed.id };
    }

    const sellerPayouts = async (cookie: string) =>
      (await http().get('/v1/wallet/payouts').set('Cookie', cookie).expect(200)).body as {
        status: string;
        reason: string;
        amountKobo: number;
      }[];

    it('pays the seller after the event, keeping our fees', async () => {
      const fees = async () =>
        Number(
          (
            await db.execute<{ b: string }>(
              sql`select coalesce((select balance_kobo from ledger_accounts where code = 'system:platform_fees'), 0) as b`,
            )
          ).rows[0]!.b,
        );
      const before = await fees();
      const { s, orderId } = await soldOrder();

      expect(await t.app.get(OrdersService).releaseDue()).toBeGreaterThanOrEqual(1);

      expect((await order(s.cookie, orderId)).status).toBe('completed');
      expect(await fees()).toBe(before + (TOTAL - PAYOUT));
      expect(await sellerPayouts(s.cookie)).toEqual([
        expect.objectContaining({ reason: 'sale', status: 'succeeded', amountKobo: PAYOUT }),
      ]);
      const w = await wallet(s.cookie);
      expect(w.balanceKobo).toBe(0);
      expect(w.entries.map((e) => [e.kind, e.amountKobo])).toEqual([
        ['payout', -PAYOUT],
        ['order_release', PAYOUT],
      ]);
      // Releasing twice does nothing.
      await t.app.get(OrdersService).releaseDue();
      expect(await sellerPayouts(s.cookie)).toHaveLength(1);
    });

    it('settles processing transfers from the webhook, and returns failed ones to the wallet', async () => {
      paystack.transferMode = 'pending';
      const first = await soldOrder();
      const second = await soldOrder();
      await t.app.get(OrdersService).releaseDue();
      expect((await sellerPayouts(first.s.cookie))[0]!.status).toBe('processing');

      const [p1] = await db.select().from(payouts).where(eq(payouts.orderId, first.orderId));
      const [p2] = await db.select().from(payouts).where(eq(payouts.orderId, second.orderId));
      Object.assign(paystack.transfers.get(p1!.reference)!, {
        status: 'success',
        fee_charged: 2_500,
      });
      Object.assign(paystack.transfers.get(p2!.reference)!, {
        status: 'failed',
        reason: 'Account closed',
      });
      await webhook({
        event: 'transfer.success',
        data: { id: 1, reference: p1!.reference, status: 'success' },
      }).expect(200);
      await webhook({
        event: 'transfer.failed',
        data: { id: 2, reference: p2!.reference, status: 'failed' },
      }).expect(200);

      expect((await sellerPayouts(first.s.cookie))[0]!.status).toBe('succeeded');
      expect((await wallet(first.s.cookie)).balanceKobo).toBe(0);
      expect((await sellerPayouts(second.s.cookie))[0]!.status).toBe('failed');
      const w = await wallet(second.s.cookie);
      expect(w.balanceKobo).toBe(PAYOUT);
      expect(w.entries[0]).toMatchObject({ kind: 'payout_returned', amountKobo: PAYOUT });
      // Sale earnings are withdrawable straight away.
      expect(w.withdrawableKobo).toBe(PAYOUT);
    });
  });

  describe('withdrawals', () => {
    it('sends money to the bank and refuses more than the balance', async () => {
      const u = await seller();
      await credit(u.userId, 500_000);
      const res = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 200_000 })
        .expect(201);
      expect(res.body).toMatchObject({
        reason: 'withdrawal',
        status: 'succeeded',
        amountKobo: 200_000,
        bankName: 'GTBank',
      });
      expect((await wallet(u.cookie)).balanceKobo).toBe(300_000);
      const over = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 300_001 })
        .expect(422);
      expect(over.body.errorCode).toBe('insufficient_wallet_balance');
      await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 99_999 })
        .expect(400);
    });

    it('holds recent top-ups back from withdrawal', async () => {
      const u = await seller();
      const reference = `rs_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
      await db.insert(payments).values({
        reference,
        userId: u.userId,
        purpose: 'wallet_topup',
        status: 'succeeded',
        amountKobo: 1_000_000,
        paidAt: new Date(),
      });
      await credit(u.userId, 1_000_000);
      await credit(u.userId, 400_000); // e.g. a past sale
      const w = await wallet(u.cookie);
      expect(w).toMatchObject({ balanceKobo: 1_400_000, withdrawableKobo: 400_000 });
      const res = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 500_000 })
        .expect(422);
      expect(res.body.errorCode).toBe('withdrawal_on_hold');
    });

    it('needs a bank account', async () => {
      const u = await signInNewUser(t);
      await credit(u.userId, 500_000);
      const res = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 200_000 })
        .expect(422);
      expect(res.body.errorCode).toBe('payout_account_required');
      expect((await wallet(u.cookie)).balanceKobo).toBe(500_000);
    });

    it('retries when Paystack is unreachable, without sending twice', async () => {
      const u = await signInNewUser(t);
      const accountId = await giveBankAccount(u.userId);
      await credit(u.userId, 500_000);
      paystack.transferMode = 'down';
      const res = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 500_000 })
        .expect(201);
      expect(res.body.status).toBe('pending');
      expect((await wallet(u.cookie)).balanceKobo).toBe(0);

      // The account can't be removed while money is on its way to it.
      const del = await http()
        .delete(`/v1/me/bank-accounts/${accountId}`)
        .set('Cookie', u.cookie)
        .expect(422);
      expect(del.body.errorCode).toBe('bank_account_payout_in_flight');

      paystack.transferMode = 'success';
      await db
        .update(payouts)
        .set({ updatedAt: new Date(Date.now() - 5 * 60_000) })
        .where(eq(payouts.userId, u.userId));
      await t.app.get(PayoutsService).sweep();
      const list = (await http().get('/v1/wallet/payouts').set('Cookie', u.cookie)).body as {
        status: string;
      }[];
      expect(list.map((p) => p.status)).toEqual(['succeeded']);
      const [row] = await db.select().from(payouts).where(eq(payouts.userId, u.userId));
      expect(row!.attempts).toBe(2);
    });

    it('flags transfers stuck on OTP for review', async () => {
      const u = await seller();
      await credit(u.userId, 200_000);
      paystack.transferMode = 'otp';
      const res = await http()
        .post('/v1/wallet/withdrawals')
        .set('Cookie', u.cookie)
        .send({ amountKobo: 200_000 })
        .expect(201);
      expect(res.body.status).toBe('needs_review');
    });
  });

  it('keeps the books balanced through all of it', async () => {
    expect(await ledger.verifyIntegrity()).toEqual([]);
  });
});
