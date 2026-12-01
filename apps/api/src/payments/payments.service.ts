import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { BadGatewayException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { CheckoutDto, PaymentDto, PaymentPurpose } from '@resell/shared';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import { UpstreamError } from '../common/http.js';
import { AppConfig } from '../config/config.service.js';
import { payments, type PaymentRow, type UserRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import {
  LedgerService,
  type AccountRef,
  type Executor,
  type Posting,
  type Tx,
} from '../ledger/ledger.service.js';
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
    orderId: p.orderId,
    listingId: p.listingId,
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

  private readonly handlers = new Map<PaymentPurpose, PaymentHandler>();

  /** Lets another module (orders, bids) decide what a successful payment of its purpose does. */
  registerHandler(purpose: PaymentPurpose, handler: PaymentHandler): void {
    this.handlers.set(purpose, handler);
  }

  async startWalletTopUp(user: UserRow, amountKobo: number): Promise<CheckoutDto> {
    const payment = await this.createPayment(this.db, {
      userId: user.id,
      purpose: 'wallet_topup',
      amountKobo,
    });
    return this.startCheckout(user, payment);
  }

  /** A pending payment row, created in the caller's transaction (e.g. with its order). */
  async createPayment(
    tx: Executor,
    input: {
      userId: string;
      purpose: PaymentPurpose;
      amountKobo: number;
      orderId?: string;
      listingId?: string;
    },
  ): Promise<PaymentRow> {
    const [row] = await tx
      .insert(payments)
      .values({ ...input, reference: newPaymentReference() })
      .returning();
    return row!;
  }

  /**
   * Opens Paystack checkout for a pending payment. If Paystack can't be reached, the payment
   * is marked failed and a 502 is thrown.
   */
  async startCheckout(user: UserRow, payment: PaymentRow): Promise<CheckoutDto> {
    try {
      const { authorizationUrl } = await this.paystack.initializeTransaction({
        email: this.customerEmail(user),
        amountKobo: payment.amountKobo,
        reference: payment.reference,
        callbackUrl: new URL('/payments/callback', this.config.get('APP_URL')).toString(),
        metadata: {
          purpose: payment.purpose,
          userId: user.id,
          orderId: payment.orderId,
          listingId: payment.listingId,
        },
      });
      await this.db.update(payments).set({ authorizationUrl }).where(eq(payments.id, payment.id));
      return { reference: payment.reference, authorizationUrl };
    } catch (error) {
      await this.db
        .update(payments)
        .set({ status: 'failed', gatewayResponse: 'Checkout could not be started' })
        .where(and(eq(payments.id, payment.id), eq(payments.status, 'pending')));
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
    let afterCommit: AfterCommit | undefined;
    const result = await this.db.transaction(async (tx) => {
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
        if (updated!.purpose === 'wallet_topup') {
          await this.ledger.post(tx, topUpPosting(updated!, feeKobo));
        } else {
          const handler = this.handlers.get(updated!.purpose);
          if (!handler) throw new Error(`No payment handler for ${updated!.purpose}`);
          afterCommit = (await handler.onPaymentSucceeded(tx, updated!, feeKobo)) ?? undefined;
        }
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
    if (afterCommit) {
      await afterCommit().catch((error: unknown) =>
        this.logger.error(
          `After payment ${reference}`,
          error instanceof Error ? error.stack : error,
        ),
      );
    }
    return result;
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

function topUpPosting(payment: PaymentRow, feeKobo: number): Posting {
  return {
    kind: 'wallet_topup',
    idempotencyKey: `payment:${payment.reference}`,
    description: 'Wallet top-up',
    lines: receivedLines(payment, feeKobo, { wallet: payment.userId }),
  };
}

/**
 * Money received through Paystack: our Paystack balance grows by the amount less Paystack's
 * fee, the fee is our expense, and `to` is credited the full amount.
 */
export function receivedLines(
  payment: PaymentRow,
  feeKobo: number,
  to: AccountRef,
): Posting['lines'] {
  return [
    { account: { system: 'paystack_balance' }, amountKobo: payment.amountKobo - feeKobo },
    { account: { system: 'paystack_fees' }, amountKobo: feeKobo },
    { account: to, amountKobo: -payment.amountKobo },
  ];
}

/** Work to do once the payment's transaction has committed (e.g. sending a refund). */
export type AfterCommit = () => Promise<void>;

export interface PaymentHandler {
  /**
   * Runs inside the transaction that marks the payment succeeded. Must post the money to the
   * ledger (idempotency key `payment:<reference>`). May return work to run after commit.
   */
  onPaymentSucceeded(tx: Tx, payment: PaymentRow, feeKobo: number): Promise<void | AfterCommit>;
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
