import { createHmac } from 'node:crypto';
import { getDrizzleToken } from '@nestjs/drizzle';
import { MIN_TOPUP_KOBO, walletSchema } from '@resell/shared';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { UpstreamError } from '../src/common/http.js';
import { ledgerLines, payments } from '../src/db/schema/index.js';
import type { Database } from '../src/db/types.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import type { PaystackTransaction } from '../src/paystack/paystack.client.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { PaymentsService } from '../src/payments/payments.service.js';
import { createTestApp, signInNewUser, type TestApp } from './app.js';

const SECRET = 'sk_test_e2e_not_a_real_key';

class FakePaystack {
  initialized: { email: string; amountKobo: number; reference: string; callbackUrl: string }[] = [];
  transactions = new Map<string, PaystackTransaction>();
  verifyCalls = 0;
  initDown = false;

  async initializeTransaction(input: FakePaystack['initialized'][number]) {
    if (this.initDown) throw new UpstreamError('paystack', 503, null);
    this.initialized.push(input);
    this.transactions.set(input.reference, {
      id: 1000 + this.initialized.length,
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
    this.verifyCalls++;
    return this.transactions.get(reference) ?? null;
  }

  async listSuccessfulTransactions() {
    return [...this.transactions.values()].filter((t) => t.status === 'success');
  }

  /** Simulates the customer paying on Paystack's checkout. */
  pay(reference: string, overrides: Partial<PaystackTransaction> = {}) {
    const trx = this.transactions.get(reference)!;
    const fees = Math.min(Math.round(trx.amount * 0.015) + 10_000, 200_000);
    Object.assign(trx, {
      status: 'success',
      fees,
      channel: 'card',
      paid_at: new Date().toISOString(),
      gateway_response: 'Approved',
      ...overrides,
    });
    return trx;
  }
}

describe('wallet and payments', () => {
  let t: TestApp;
  let db: Database;
  const paystack = new FakePaystack();
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(PaystackClient).useValue(paystack));
    db = t.app.get<Database>(getDrizzleToken());
  });

  afterAll(async () => {
    await t.app.close();
  });

  async function topUp(cookie: string, amountKobo = 500_000): Promise<string> {
    const res = await http()
      .post('/v1/wallet/top-ups')
      .set('Cookie', cookie)
      .send({ amountKobo })
      .expect(201);
    return (res.body as { reference: string }).reference;
  }

  async function wallet(cookie: string) {
    const res = await http().get('/v1/wallet').set('Cookie', cookie).expect(200);
    return walletSchema.parse(res.body);
  }

  function webhook(body: unknown, signature?: string) {
    const raw = JSON.stringify(body);
    return http()
      .post('/v1/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set(
        'x-paystack-signature',
        signature ?? createHmac('sha512', SECRET).update(raw).digest('hex'),
      )
      .send(raw);
  }

  const chargeSuccess = (trx: PaystackTransaction) => ({ event: 'charge.success', data: trx });

  it('requires a session', async () => {
    await http().get('/v1/wallet').expect(401);
    await http().post('/v1/wallet/top-ups').send({ amountKobo: 500_000 }).expect(401);
  });

  it('starts with an empty wallet', async () => {
    const { cookie } = await signInNewUser(t);
    expect(await wallet(cookie)).toEqual({ balanceKobo: 0, withdrawableKobo: 0, entries: [] });
  });

  it('validates the top-up amount', async () => {
    const { cookie } = await signInNewUser(t);
    await http()
      .post('/v1/wallet/top-ups')
      .set('Cookie', cookie)
      .send({ amountKobo: MIN_TOPUP_KOBO - 1 })
      .expect(400);
    await http()
      .post('/v1/wallet/top-ups')
      .set('Cookie', cookie)
      .send({ amountKobo: 1000.5 })
      .expect(400);
  });

  it('tops up through Paystack checkout and credits the wallet once paid', async () => {
    const { cookie } = await signInNewUser(t);
    const res = await http()
      .post('/v1/wallet/top-ups')
      .set('Cookie', cookie)
      .send({ amountKobo: 1_000_000 })
      .expect(201);
    const { reference, authorizationUrl } = res.body as {
      reference: string;
      authorizationUrl: string;
    };
    expect(reference).toMatch(/^rs_[a-z0-9]{20}$/);
    expect(authorizationUrl).toBe(`https://checkout.paystack.com/${reference}`);
    const init = paystack.initialized.at(-1)!;
    expect(init).toMatchObject({
      amountKobo: 1_000_000,
      reference,
      callbackUrl: 'http://localhost:3000/payments/callback',
    });
    expect(init.email).toMatch(/@example\.com$/);

    // Customer hasn't paid yet.
    const pending = await http().get(`/v1/payments/${reference}`).set('Cookie', cookie).expect(200);
    expect(pending.body).toMatchObject({ status: 'pending', amountKobo: 1_000_000, paidAt: null });
    expect((await wallet(cookie)).balanceKobo).toBe(0);

    // Paid; the return page asks again.
    paystack.pay(reference);
    const paid = await http().get(`/v1/payments/${reference}`).set('Cookie', cookie).expect(200);
    expect(paid.body).toMatchObject({ status: 'succeeded', purpose: 'wallet_topup' });
    const w = await wallet(cookie);
    expect(w.balanceKobo).toBe(1_000_000);
    expect(w.entries).toEqual([
      expect.objectContaining({
        kind: 'wallet_topup',
        amountKobo: 1_000_000,
        description: 'Wallet top-up',
      }),
    ]);

    // Settled payments aren't re-verified.
    const calls = paystack.verifyCalls;
    await http().get(`/v1/payments/${reference}`).set('Cookie', cookie).expect(200);
    expect(paystack.verifyCalls).toBe(calls);
  });

  it('credits from the webhook exactly once, even when replayed or racing the return page', async () => {
    const { cookie } = await signInNewUser(t);
    const reference = await topUp(cookie, 750_000);
    const trx = paystack.pay(reference);

    const results = await Promise.all([
      webhook(chargeSuccess(trx)),
      webhook(chargeSuccess(trx)),
      http().get(`/v1/payments/${reference}`).set('Cookie', cookie),
      webhook(chargeSuccess(trx)),
    ]);
    for (const r of results) expect(r.status).toBe(200);
    await webhook(chargeSuccess(trx)).expect(200);

    const w = await wallet(cookie);
    expect(w.balanceKobo).toBe(750_000);
    expect(w.entries).toHaveLength(1);
    expect(await t.app.get(LedgerService).verifyIntegrity()).toEqual([]);
  });

  it('records the Paystack fee as our expense, not the customer’s', async () => {
    const { cookie } = await signInNewUser(t);
    const reference = await topUp(cookie, 2_000_000);
    const trx = paystack.pay(reference, { fees: 40_000 });
    await webhook(chargeSuccess(trx)).expect(200);
    const [row] = await db.select().from(payments).where(eq(payments.reference, reference));
    expect(row).toMatchObject({ status: 'succeeded', feeKobo: 40_000, channel: 'card' });
    expect((await wallet(cookie)).balanceKobo).toBe(2_000_000);
    const balances = await db.execute<{ code: string; balance_kobo: string }>(
      sql`select code, balance_kobo from ledger_accounts where code like 'system:%'`,
    );
    const byCode = Object.fromEntries(balances.rows.map((r) => [r.code, Number(r.balance_kobo)]));
    expect(byCode['system:paystack_fees']).toBeGreaterThanOrEqual(40_000);
  });

  it('rejects webhooks without a valid signature', async () => {
    const { cookie } = await signInNewUser(t);
    const reference = await topUp(cookie);
    const trx = paystack.pay(reference);
    await webhook(chargeSuccess(trx), 'deadbeef').expect(401);
    const forged = createHmac('sha512', 'wrong-secret').update(JSON.stringify(chargeSuccess(trx)));
    await webhook(chargeSuccess(trx), forged.digest('hex')).expect(401);
    await http().post('/v1/payments/paystack/webhook').send(chargeSuccess(trx)).expect(401);
    expect((await wallet(cookie)).balanceKobo).toBe(0);
  });

  it('accepts and ignores webhooks for charges that aren’t ours', async () => {
    await webhook({ event: 'charge.success', data: { id: 1, reference: 'someone-else' } }).expect(
      200,
    );
    await webhook({ event: 'transfer.success', data: { id: 2, reference: 'tr_1' } }).expect(200);
  });

  it('holds a payment with the wrong amount for review instead of crediting it', async () => {
    const { cookie } = await signInNewUser(t);
    const reference = await topUp(cookie, 500_000);
    const trx = paystack.pay(reference, { amount: 50_000 });
    await webhook(chargeSuccess(trx)).expect(200);
    const res = await http().get(`/v1/payments/${reference}`).set('Cookie', cookie).expect(200);
    expect(res.body.status).toBe('needs_review');
    expect((await wallet(cookie)).balanceKobo).toBe(0);
  });

  it('marks failed charges as failed', async () => {
    const { cookie } = await signInNewUser(t);
    const reference = await topUp(cookie);
    paystack.pay(reference, { status: 'failed', fees: null, gateway_response: 'Declined' });
    const res = await http().get(`/v1/payments/${reference}`).set('Cookie', cookie).expect(200);
    expect(res.body.status).toBe('failed');
  });

  it('keeps payments private to their owner', async () => {
    const alice = await signInNewUser(t);
    const bob = await signInNewUser(t);
    const reference = await topUp(alice.cookie);
    await http().get(`/v1/payments/${reference}`).set('Cookie', bob.cookie).expect(404);
    await http().get('/v1/payments/not-a-reference').set('Cookie', bob.cookie).expect(400);
  });

  it('fails the payment cleanly when Paystack is down', async () => {
    const { cookie, userId } = await signInNewUser(t);
    paystack.initDown = true;
    try {
      const res = await http()
        .post('/v1/wallet/top-ups')
        .set('Cookie', cookie)
        .send({ amountKobo: 500_000 })
        .expect(502);
      expect(res.body.errorCode).toBe('paystack_unavailable');
    } finally {
      paystack.initDown = false;
    }
    const rows = await db.select().from(payments).where(eq(payments.userId, userId));
    expect(rows.map((r) => r.status)).toEqual(['failed']);
  });

  describe('reconciliation', () => {
    const age = (reference: string, ms: number) =>
      db
        .update(payments)
        .set({ createdAt: new Date(Date.now() - ms) })
        .where(eq(payments.reference, reference));

    it('settles missed webhooks and abandons day-old checkouts', async () => {
      const { cookie } = await signInNewUser(t);
      const paid = await topUp(cookie, 600_000);
      const stale = await topUp(cookie, 700_000);
      const fresh = await topUp(cookie, 800_000);
      paystack.pay(paid);
      paystack.pay(fresh); // too recent to sweep; the webhook/return page will handle it
      await age(paid, 10 * 60_000);
      await age(stale, 25 * 3_600_000);

      await t.app.get(PaymentsService).sweepPending();

      const statuses = Object.fromEntries(
        (
          await db
            .select()
            .from(payments)
            .where(sql`${payments.reference} in (${paid}, ${stale}, ${fresh})`)
        ).map((p) => [p.reference, p.status]),
      );
      expect(statuses).toEqual({ [paid]: 'succeeded', [stale]: 'abandoned', [fresh]: 'pending' });
      expect((await wallet(cookie)).balanceKobo).toBe(600_000);

      // The customer finishes the abandoned checkout later and the webhook is lost:
      // the daily comparison with Paystack still credits it.
      paystack.pay(stale);
      const { credited, unknown } = await t.app
        .get(PaymentsService)
        .reconcileWithPaystack(new Date(0), new Date());
      expect(credited).toBeGreaterThanOrEqual(1);
      expect(unknown).toEqual([]);
      expect((await wallet(cookie)).balanceKobo).toBe(600_000 + 700_000 + 800_000);
    });

    it('reports Paystack charges we have no record of', async () => {
      paystack.transactions.set('rs_unknown000000000000', {
        id: 9,
        status: 'success',
        reference: 'rs_unknown000000000000',
        amount: 100,
        currency: 'NGN',
        fees: 0,
        channel: 'card',
        paid_at: new Date().toISOString(),
        gateway_response: 'Approved',
      });
      try {
        const { unknown } = await t.app
          .get(PaymentsService)
          .reconcileWithPaystack(new Date(0), new Date());
        expect(unknown).toEqual(['rs_unknown000000000000']);
      } finally {
        paystack.transactions.delete('rs_unknown000000000000');
      }
    });
  });

  describe('ledger guarantees', () => {
    it('refuses to change posted lines', async () => {
      await expect(
        db
          .update(ledgerLines)
          .set({ amountKobo: 1 })
          .where(sql`true`),
      ).rejects.toThrow();
      await expect(db.delete(ledgerLines).where(sql`true`)).rejects.toThrow();
    });

    it('refuses an unbalanced transaction at commit', async () => {
      const { userId } = await signInNewUser(t);
      await expect(
        db.transaction(async (tx) => {
          const [trx] = await tx
            .execute<{ id: string }>(
              sql`insert into ledger_transactions (kind, idempotency_key, description) values ('wallet_topup', ${`bad:${userId}`}, 'bad') returning id`,
            )
            .then((r) => r.rows);
          const [account] = await tx
            .execute<{ id: string }>(
              sql`insert into ledger_accounts (code, normal_side, user_id) values (${`wallet:${userId}`}, 'credit', ${userId}) returning id`,
            )
            .then((r) => r.rows);
          await tx
            .insert(ledgerLines)
            .values({ transactionId: trx!.id, accountId: account!.id, amountKobo: -100 });
        }),
      ).rejects.toThrow();
      expect(await t.app.get(LedgerService).walletBalance(userId)).toBe(0);
    });

    it('never lets a wallet go below zero', async () => {
      const { userId } = await signInNewUser(t);
      const ledger = t.app.get(LedgerService);
      await expect(
        db.transaction((tx) =>
          ledger.post(tx, {
            kind: 'wallet_topup',
            idempotencyKey: `overdraw:${userId}`,
            description: 'overdraw',
            lines: [
              { account: { wallet: userId }, amountKobo: 100 },
              { account: { system: 'paystack_balance' }, amountKobo: -100 },
            ],
          }),
        ),
      ).rejects.toThrow('Insufficient funds');
      await expect(
        ledger.post(db, {
          kind: 'wallet_topup',
          idempotencyKey: 'unbalanced',
          description: 'x',
          lines: [{ account: { wallet: userId }, amountKobo: 100 }],
        }),
      ).rejects.toThrow('does not balance');
    });
  });
});
