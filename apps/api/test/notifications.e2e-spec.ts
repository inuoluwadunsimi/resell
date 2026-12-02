import { randomUUID } from 'node:crypto';
import { getDrizzleToken } from '@nestjs/drizzle';
import { and, eq, inArray, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import request from 'supertest';
import { AuctionsService } from '../src/auctions/auctions.service.js';
import { UpstreamError } from '../src/common/http.js';
import { notifications, users } from '../src/db/schema/index.js';
import type { Database } from '../src/db/types.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import {
  NOTIFICATION_TRANSPORTS,
  type EmailMessage,
  type NotificationTransports,
} from '../src/notifications/transports.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { createTestApp, signInNewUser, uniquePhone, type TestApp } from './app.js';
import { FakePaystack } from './fake-paystack.js';

class CapturingTransports implements NotificationTransports {
  emails: EmailMessage[] = [];
  texts: { to: string; text: string }[] = [];
  fail: Error | null = null;

  async email(m: EmailMessage) {
    if (this.fail) throw this.fail;
    this.emails.push(m);
  }

  async sms(to: string, text: string) {
    if (this.fail) throw this.fail;
    this.texts.push({ to, text });
  }
}

describe('notifications', () => {
  let t: TestApp;
  let db: Database;
  let ledger: LedgerService;
  let service: NotificationsService;
  const transports = new CapturingTransports();
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((b) =>
      b
        .overrideProvider(PaystackClient)
        .useValue(new FakePaystack())
        .overrideProvider(NOTIFICATION_TRANSPORTS)
        .useValue(transports),
    );
    db = t.app.get<Database>(getDrizzleToken());
    ledger = t.app.get(LedgerService);
    service = t.app.get(NotificationsService);
  }, 30_000);

  afterAll(async () => {
    await t.app.close();
  });

  afterEach(() => {
    transports.fail = null;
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

  async function seller() {
    const s = await signInNewUser(t);
    await db.execute(sql`
      insert into bank_accounts (user_id, bank_code, bank_name, account_number, account_name, paystack_recipient_code, is_default)
      values (${s.userId}, '058', 'GTBank', ${String(Date.now() * 10 + (seq++ % 10)).slice(-10)}, 'ADA', 'RCP_test', true)`);
    // Sellers with a phone get the time-sensitive messages by SMS too.
    await db.update(users).set({ phone: uniquePhone() }).where(eq(users.id, s.userId));
    return s;
  }

  async function publish(cookie: string, body: object) {
    const event = (
      await http()
        .post('/v1/events')
        .set('Cookie', cookie)
        .send({
          name: `Asake Live ${Date.now()} ${seq++}`,
          venue: 'Eko Hotel',
          city: 'Lagos',
          startsAt: new Date(Date.now() + 10 * 24 * 3_600_000).toISOString(),
          category: 'concert',
        })
        .expect(201)
    ).body as { id: string };
    const id = (
      (
        await http()
          .post('/v1/listings')
          .set('Cookie', cookie)
          .send({ eventId: event.id, ticketCount: 1, ticketType: 'VIP', ...body })
          .expect(201)
      ).body as { id: string }
    ).id;
    await http()
      .post(`/v1/listings/${id}/tickets`)
      .set('Cookie', cookie)
      .attach('file', await QRCode.toBuffer(`NOTIFY-${randomUUID()}`), 'ticket.png')
      .expect(201);
    await http().post(`/v1/listings/${id}/publish`).set('Cookie', cookie).expect(200);
    return id;
  }

  const outbox = (userId: string) =>
    db.select().from(notifications).where(eq(notifications.userId, userId));

  it('tells buyer and seller about a sale, by email, and the seller by SMS too', async () => {
    const s = await seller();
    const listing = await publish(s.cookie, { type: 'fixed', priceKobo: 2_500_000 });
    const b = await signInNewUser(t);
    await credit(b.userId, 2_575_000);
    await http()
      .post(`/v1/listings/${listing}/orders`)
      .set('Cookie', b.cookie)
      .send({ method: 'wallet' })
      .expect(201);

    expect((await outbox(b.userId)).map((n) => [n.kind, n.channel])).toEqual([
      ['order_paid_buyer', 'email'],
    ]);
    expect((await outbox(s.userId)).map((n) => [n.kind, n.channel]).sort()).toEqual([
      ['order_paid_seller', 'email'],
      ['order_paid_seller', 'sms'],
    ]);

    await service.dispatch();
    const buyerEmail = transports.emails.find((e) =>
      e.subject.startsWith('Your tickets for Asake'),
    );
    expect(buyerEmail?.text).toContain('/orders/');
    expect(buyerEmail?.html).toContain('Get your tickets');
    expect(transports.texts.at(-1)?.text).toMatch(/you sold your tickets/);
    expect((await outbox(s.userId)).every((n) => n.status === 'sent')).toBe(true);
  });

  it('tells the outbid bidder, then winner, losers and seller when the auction ends', async () => {
    const s = await seller();
    const listing = await publish(s.cookie, {
      type: 'auction',
      startPriceKobo: 1_000_000,
      minIncrementKobo: 100_000,
      auctionEndsAt: new Date(Date.now() + 2 * 24 * 3_600_000).toISOString(),
    });
    const [a, b] = [await signInNewUser(t), await signInNewUser(t)];
    await credit(a.userId, 5_000_000);
    await credit(b.userId, 5_000_000);
    const bid = (cookie: string, amountKobo: number) =>
      http()
        .post(`/v1/listings/${listing}/bids`)
        .set('Cookie', cookie)
        .send({ amountKobo, method: 'wallet' })
        .expect(201);
    await bid(a.cookie, 1_000_000);
    await bid(a.cookie, 1_100_000); // raising your own lead tells nobody
    expect(await outbox(a.userId)).toEqual([]);
    await bid(b.cookie, 1_200_000);
    expect((await outbox(a.userId)).map((n) => n.kind)).toEqual(['outbid']);

    await db.execute(
      sql`update listings set auction_ends_at = now() - interval '1 second' where id = ${listing}`,
    );
    await t.app.get(AuctionsService).closeDue();
    expect((await outbox(b.userId)).map((n) => n.kind)).toEqual(['auction_won']);
    expect((await outbox(a.userId)).map((n) => n.kind).sort()).toEqual(['auction_lost', 'outbid']);
    expect(
      (await outbox(s.userId))
        .filter((n) => n.kind === 'auction_ended_seller')
        .map((n) => n.channel)
        .sort(),
    ).toEqual(['email', 'sms']);
  });

  it('retries failures with backoff and gives up on permanent errors', async () => {
    const u = await signInNewUser(t);
    const key = randomUUID();
    const queue = () =>
      service.queue(db, u.userId, {
        kind: 'test',
        key,
        subject: 'Hello',
        paragraphs: ['Hi'],
      });
    await queue();
    await queue(); // same key: no duplicate
    expect(await outbox(u.userId)).toHaveLength(1);

    transports.fail = new UpstreamError('resend', 503, null);
    await service.dispatch();
    let [row] = await outbox(u.userId);
    expect(row).toMatchObject({ status: 'pending', attempts: 1 });
    expect(row!.sendAfter.getTime()).toBeGreaterThan(Date.now());

    // Due again later; this time the provider rejects the message outright.
    transports.fail = new UpstreamError('resend', 422, { message: 'invalid to' });
    await service.dispatch(new Date(Date.now() + 10 * 60_000));
    [row] = await outbox(u.userId);
    expect(row).toMatchObject({ status: 'failed', attempts: 2 });
  });

  it('skips suspended users', async () => {
    const u = await signInNewUser(t);
    await db.update(users).set({ status: 'suspended' }).where(eq(users.id, u.userId));
    await service.queue(db, u.userId, {
      kind: 'test',
      key: randomUUID(),
      subject: 'x',
      paragraphs: [],
    });
    expect(
      await db
        .select()
        .from(notifications)
        .where(and(inArray(notifications.userId, [u.userId]))),
    ).toEqual([]);
  });
});
