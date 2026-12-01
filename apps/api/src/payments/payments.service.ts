import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { CheckoutDto, PaymentDto } from '@resell/shared';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import { UpstreamError } from '../common/http.js';
import { AppConfig } from '../config/config.service.js';
import { payments, webhookEvents, type PaymentRow, type UserRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { LedgerService, type Posting } from '../ledger/ledger.service.js';
import { PaystackClient, type PaystackTransaction } from '../paystack/paystack.client.js';

const REFERENCE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const REFERENCE_PREFIX = 'rs_';

export function newPaymentReference(): string {
  let ref = REFERENCE_PREFIX;
  for (let i = 0; i < 20; i++) ref += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return ref;
}

/** Payments that may still turn into money: Paystack can complete an "abandoned" checkout later. */
const OPEN_STATUSES = ['pending', 'abandoned'] as const;

export function toPaymentDto(p: PaymentRow): PaymentDto {
  return {
    reference: p.reference,
    purpose: p.purpose,
    status: p.status,
    amountKobo: p.amountKobo,
    createdAt: p.createdAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
  };
}

/**
 * Money in through Paystack. Every path (the customer returning, the webhook, the
 * reconciler) ends in `apply`, which locks the payment row, so a payment is credited once.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly paystack: PaystackClient,
    private readonly ledger: LedgerService,
    private readonly config: AppConfig,
  ) {}

  async startWalletTopUp(user: UserRow, amountKobo: number): Promise<CheckoutDto> {
    const reference = newPaymentReference();
    await this.db
      .insert(payments)
      .values({ reference, userId: user.id, purpose: 'wallet_topup', amountKobo });
    try {
      const { authorizationUrl } = await this.paystack.initializeTransaction({
        email: this.customerEmail(user),
        amountKobo,
        reference,
        callbackUrl: new URL('/wallet/callback', this.config.get('APP_URL')).toString(),
        metadata: { purpose: 'wallet_topup', userId: user.id },
      });
      await this.db
        .update(payments)
        .set({ authorizationUrl })
        .where(eq(payments.reference, reference));
      return { reference, authorizationUrl };
    } catch (error) {
      await this.db
        .update(payments)
        .set({ status: 'failed', gatewayResponse: 'Checkout could not be started' })
        .where(eq(payments.reference, reference));
      throw paymentsUnavailable(error);
    }
  }

  /** The customer's view of a payment. A pending one is checked with Paystack first. */
  async getForUser(userId: string, reference: string): Promise<PaymentDto> {
    let payment = await this.find(reference);
    if (!payment || payment.userId !== userId) throw new NotFoundException('Payment not found');
    if (payment.status === 'pending') {
      try {
        payment = (await this.refresh(reference)) ?? payment;
      } catch (error) {
        // Paystack being slow shouldn't break the page; the webhook or reconciler will settle it.
        this.logger.warn(`Could not verify ${reference}: ${String(error)}`);
      }
    }
    return toPaymentDto(payment);
  }

  /** Asks Paystack for the truth about a payment and applies it. */
  async refresh(reference: string): Promise<PaymentRow | null> {
    const trx = await this.paystack.verifyTransaction(reference);
    return this.apply(reference, trx);
  }

  /**
   * Applies Paystack's view of a transaction to our payment, once. Successful payments are
   * posted to the ledger in the same database transaction as the status change.
   */
  async apply(reference: string, trx: PaystackTransaction | null): Promise<PaymentRow | null> {
    return this.db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.reference, reference))
        .for('update');
      if (!payment) return null;
      if (!trx || !(OPEN_STATUSES as readonly string[]).includes(payment.status)) return payment;

      const details = {
        paystackTransactionId: trx.id,
        channel: trx.channel,
        gatewayResponse: trx.gateway_response?.slice(0, 500) ?? null,
      };

      if (trx.status === 'success') {
        const mismatch =
          trx.reference !== payment.reference
            ? 'reference'
            : trx.currency !== payment.currency
              ? `currency ${trx.currency}`
              : trx.amount !== payment.amountKobo
                ? `amount ${trx.amount}, expected ${payment.amountKobo}`
                : null;
        if (mismatch) {
          this.logger.error(`Payment ${reference} needs review: Paystack reports ${mismatch}`);
          const [updated] = await tx
            .update(payments)
            .set({ ...details, status: 'needs_review', reviewReason: `Paystack ${mismatch}` })
            .where(eq(payments.id, payment.id))
            .returning();
          return updated!;
        }
        const feeKobo = Math.max(0, Math.min(trx.fees ?? 0, payment.amountKobo));
        const [updated] = await tx
          .update(payments)
          .set({
            ...details,
            status: 'succeeded',
            feeKobo,
            paidAt: trx.paid_at ? new Date(trx.paid_at) : new Date(),
          })
          .where(eq(payments.id, payment.id))
          .returning();
        await this.ledger.post(tx, postingFor(updated!, feeKobo));
        return updated!;
      }

      if (trx.status === 'failed' && payment.status === 'pending') {
        const [updated] = await tx
          .update(payments)
          .set({ ...details, status: 'failed' })
          .where(eq(payments.id, payment.id))
          .returning();
        return updated!;
      }

      if (trx.status === 'reversed') {
        this.logger.error(`Payment ${reference} was reversed before we credited it`);
        const [updated] = await tx
          .update(payments)
          .set({ ...details, status: 'needs_review', reviewReason: 'Paystack reversed' })
          .where(eq(payments.id, payment.id))
          .returning();
        return updated!;
      }

      // abandoned / ongoing / pending / processing / queued: nothing final yet.
      return payment;
    });
  }

  /**
   * Paystack webhook. The signature is an HMAC-SHA512 of the raw body with our secret key.
   * Deliveries are recorded and deduplicated; the payload is only a hint, and the
   * transaction is re-verified with Paystack before anything is credited.
   */
  async handlePaystackWebhook(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = this.config.get('PAYSTACK_SECRET_KEY');
    if (!secret || !rawBody || !signature || !validSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid signature');
    }
    const body = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      data?: { id?: number | string; reference?: string };
    };
    const event = String(body.event ?? 'unknown');
    const identity = body.data?.id ?? body.data?.reference;
    const dedupeKey = `paystack:${event}:${identity ?? createHmac('sha256', 'dedupe').update(rawBody).digest('hex')}`;

    const [inserted] = await this.db
      .insert(webhookEvents)
      .values({ provider: 'paystack', dedupeKey, event, payload: body })
      .onConflictDoNothing({ target: webhookEvents.dedupeKey })
      .returning();
    const record =
      inserted ??
      (
        await this.db.select().from(webhookEvents).where(eq(webhookEvents.dedupeKey, dedupeKey))
      )[0]!;
    if (record.processedAt) return;

    try {
      const reference = body.data?.reference;
      if (event === 'charge.success' && reference?.startsWith(REFERENCE_PREFIX)) {
        const applied = await this.refresh(reference);
        if (!applied) this.logger.error(`Paystack charge for unknown reference ${reference}`);
      }
      await this.db
        .update(webhookEvents)
        .set({ processedAt: new Date(), error: null })
        .where(eq(webhookEvents.id, record.id));
    } catch (error) {
      await this.db
        .update(webhookEvents)
        .set({ error: String(error).slice(0, 1000) })
        .where(eq(webhookEvents.id, record.id));
      // A non-2xx makes Paystack retry the delivery.
      throw error;
    }
  }

  /**
   * Verifies payments still pending after 5 minutes (missed webhooks, customers who
   * closed the tab). Ones Paystack still hasn't completed after 24 hours become abandoned.
   */
  async sweepPending(now = new Date()): Promise<{ checked: number; settled: number }> {
    const due = await this.db
      .select({ reference: payments.reference, createdAt: payments.createdAt })
      .from(payments)
      .where(
        and(
          eq(payments.status, 'pending'),
          lt(payments.createdAt, new Date(now.getTime() - 5 * 60_000)),
        ),
      )
      .orderBy(asc(payments.createdAt))
      .limit(200);
    let settled = 0;
    for (const { reference, createdAt } of due) {
      try {
        const result = await this.refresh(reference);
        if (result?.status !== 'pending') {
          settled++;
          continue;
        }
        if (createdAt.getTime() < now.getTime() - 24 * 3_600_000) {
          await this.db
            .update(payments)
            .set({ status: 'abandoned' })
            .where(and(eq(payments.reference, reference), eq(payments.status, 'pending')));
          settled++;
        }
      } catch (error) {
        this.logger.warn(`Reconcile ${reference} failed: ${String(error)}`);
      }
    }
    return { checked: due.length, settled };
  }

  /**
   * Compares Paystack's successful transactions in a window with ours. Credits any we
   * missed (e.g. completed after we marked them abandoned) and reports any we don't know.
   */
  async reconcileWithPaystack(
    from: Date,
    to: Date,
  ): Promise<{ credited: number; unknown: string[] }> {
    const transactions = (await this.paystack.listSuccessfulTransactions(from, to)).filter((t) =>
      t.reference.startsWith(REFERENCE_PREFIX),
    );
    if (!transactions.length) return { credited: 0, unknown: [] };
    const ours = await this.db
      .select({ reference: payments.reference, status: payments.status })
      .from(payments)
      .where(
        inArray(
          payments.reference,
          transactions.map((t) => t.reference),
        ),
      );
    const byRef = new Map(ours.map((p) => [p.reference, p.status]));
    let credited = 0;
    const unknown: string[] = [];
    for (const trx of transactions) {
      const status = byRef.get(trx.reference);
      if (!status) unknown.push(trx.reference);
      else if ((OPEN_STATUSES as readonly string[]).includes(status)) {
        const applied = await this.apply(trx.reference, trx);
        if (applied?.status === 'succeeded') credited++;
      }
    }
    if (credited) this.logger.warn(`Reconciliation credited ${credited} missed payment(s)`);
    if (unknown.length)
      this.logger.error(`Paystack charges we have no record of: ${unknown.join(', ')}`);
    return { credited, unknown };
  }

  private find(reference: string): Promise<PaymentRow | undefined> {
    return this.db
      .select()
      .from(payments)
      .where(eq(payments.reference, reference))
      .then((rows) => rows[0]);
  }

  /** Paystack requires an email. Phone-only users get a stable address on our domain. */
  private customerEmail(user: UserRow): string {
    if (user.email) return user.email;
    const host = new URL(this.config.get('APP_URL')).hostname;
    const domain = host === 'localhost' || !host.includes('.') ? 'example.com' : host;
    return `u-${user.id}@customers.${domain.replace(/^www\./, '')}`;
  }
}

function postingFor(payment: PaymentRow, feeKobo: number): Posting {
  switch (payment.purpose) {
    case 'wallet_topup':
      return {
        kind: 'wallet_topup',
        idempotencyKey: `payment:${payment.reference}`,
        description: 'Wallet top-up',
        lines: [
          { account: { system: 'paystack_balance' }, amountKobo: payment.amountKobo - feeKobo },
          { account: { system: 'paystack_fees' }, amountKobo: feeKobo },
          { account: { wallet: payment.userId }, amountKobo: -payment.amountKobo },
        ],
      };
  }
}

export function validSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac('sha512', secret).update(rawBody).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function paymentsUnavailable(error: unknown): Error {
  if (error instanceof UpstreamError) {
    return new BadGatewayException({
      message: 'Payments are temporarily unavailable. Please try again shortly.',
      errorCode: 'paystack_unavailable',
    });
  }
  return error instanceof Error ? error : new Error(String(error));
}
