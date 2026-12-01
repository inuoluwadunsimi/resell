import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, lt, or, sql } from 'drizzle-orm';
import { UpstreamError } from '../common/http.js';
import { payments, refunds, type PaymentRow, type RefundRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { LedgerService, type AccountRef, type Tx } from '../ledger/ledger.service.js';
import { PaystackClient, type PaystackRefund } from '../paystack/paystack.client.js';

export const REFUND_REFERENCE_PREFIX = 'rf_';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_ATTEMPTS = 5;

export function newRefundReference(): string {
  let ref = REFUND_REFERENCE_PREFIX;
  for (let i = 0; i < 20; i++) ref += ALPHABET[randomInt(ALPHABET.length)];
  return ref;
}

const FINAL = ['processed', 'failed', 'needs_review'] as const;

/**
 * Money back to the card or bank account it came from, through Paystack Refunds. Always the
 * full payment, at most once per payment.
 *
 * The money moves into `refunds_in_transit` when the refund is created. Paystack's answer
 * (direct, webhook or reconciler) settles it once: processed takes it out of our Paystack
 * balance; failed puts it in the user's wallet so it isn't lost. Paystack keeps its original
 * charge fee, which the platform absorbs.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly paystack: PaystackClient,
    private readonly ledger: LedgerService,
  ) {}

  /**
   * Creates a refund in the caller's transaction; call `dispatch` once it commits.
   * With `from`, moves the payment's amount from that account into `refunds_in_transit`;
   * without, the caller has already put it there.
   */
  async create(
    tx: Tx,
    input: { payment: PaymentRow; reason: string; from?: AccountRef },
  ): Promise<RefundRow> {
    const { payment } = input;
    if (payment.status !== 'succeeded') {
      throw new Error(`Can't refund ${payment.reference}: it is ${payment.status}`);
    }
    const [refund] = await tx
      .insert(refunds)
      .values({
        reference: newRefundReference(),
        paymentId: payment.id,
        userId: payment.userId,
        amountKobo: payment.amountKobo,
        reason: input.reason,
      })
      .returning();
    if (input.from) {
      await this.ledger.post(tx, {
        kind: 'refund',
        idempotencyKey: `refund:${refund!.reference}`,
        description: `Refund: ${input.reason}`,
        lines: [
          { account: input.from, amountKobo: payment.amountKobo },
          { account: { system: 'refunds_in_transit' }, amountKobo: -payment.amountKobo },
        ],
      });
    }
    return refund!;
  }

  /**
   * Asks Paystack to refund a pending refund. Safe to repeat: our reference makes Paystack
   * refuse a duplicate, and a retry first looks for the earlier attempt. Errors are recorded,
   * not thrown; the reconciler retries.
   */
  async dispatch(id: string): Promise<void> {
    const [row] = await this.db
      .select({ refund: refunds, payment: payments })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(refunds.id, id));
    if (!row || row.refund.status !== 'pending') return;
    const { reference, attempts } = row.refund;

    try {
      if (attempts > 0) {
        const existing = await this.paystack.findRefund(reference);
        if (existing) {
          await this.apply(reference, existing);
          return;
        }
      }
      const claimed = await this.db
        .update(refunds)
        .set({ attempts: sql`${refunds.attempts} + 1` })
        .where(
          and(eq(refunds.id, id), eq(refunds.status, 'pending'), eq(refunds.attempts, attempts)),
        )
        .returning({ id: refunds.id });
      if (!claimed.length) return; // someone else is dispatching it
      const { refund, duplicate } = await this.paystack.createRefund({
        transaction: row.payment.paystackTransactionId ?? row.payment.reference,
        reference,
      });
      const result = refund ?? (duplicate ? await this.paystack.findRefund(reference) : null);
      if (result) await this.apply(reference, result);
    } catch (error) {
      const message =
        error instanceof UpstreamError
          ? `Paystack ${error.status}: ${JSON.stringify(error.body)?.slice(0, 300)}`
          : String(error);
      this.logger.warn(`Refund ${reference} attempt failed: ${message}`);
      const giveUp = attempts + 1 >= MAX_ATTEMPTS;
      await this.db
        .update(refunds)
        .set({
          failureReason: message.slice(0, 500),
          ...(giveUp ? { status: 'needs_review' as const } : {}),
        })
        .where(and(eq(refunds.id, id), eq(refunds.status, 'pending')));
      if (giveUp)
        this.logger.error(`Refund ${reference} needs review after ${MAX_ATTEMPTS} attempts`);
    }
  }

  /** Webhooks identify a refund by the original payment's reference. */
  async refreshForPayment(paymentReference: string): Promise<RefundRow | null> {
    const [row] = await this.db
      .select({ reference: refunds.reference })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(eq(payments.reference, paymentReference));
    return row ? this.refresh(row.reference) : null;
  }

  async refresh(reference: string): Promise<RefundRow | null> {
    const found = await this.paystack.findRefund(reference);
    if (found) return this.apply(reference, found);
    const [row] = await this.db.select().from(refunds).where(eq(refunds.reference, reference));
    return row ?? null;
  }

  /** Applies Paystack's view of a refund, once. */
  async apply(reference: string, result: PaystackRefund): Promise<RefundRow | null> {
    return this.db.transaction(async (tx) => {
      const [refund] = await tx
        .select()
        .from(refunds)
        .where(eq(refunds.reference, reference))
        .for('update');
      if (!refund) return null;
      if ((FINAL as readonly string[]).includes(refund.status)) return refund;
      const set = (values: Partial<RefundRow>) =>
        tx
          .update(refunds)
          .set(values)
          .where(eq(refunds.id, refund.id))
          .returning()
          .then((r) => r[0]!);
      const details = { paystackRefundId: result.id ?? refund.paystackRefundId };

      if (Number(result.amount) !== refund.amountKobo) {
        this.logger.error(`Refund ${reference} amount mismatch: Paystack ${result.amount}`);
        return set({
          ...details,
          status: 'needs_review',
          failureReason: `Paystack amount ${result.amount}`,
        });
      }

      switch (result.status) {
        case 'processed':
          await this.ledger.post(tx, {
            kind: 'refund_settled',
            idempotencyKey: `refund-settled:${refund.reference}`,
            description: `Refund sent: ${refund.reason}`,
            lines: [
              { account: { system: 'refunds_in_transit' }, amountKobo: refund.amountKobo },
              { account: { system: 'paystack_balance' }, amountKobo: -refund.amountKobo },
            ],
          });
          return set({
            ...details,
            status: 'processed',
            completedAt: new Date(),
            failureReason: null,
          });
        case 'failed':
          // The money must reach the user somehow: their wallet, which they can withdraw.
          await this.ledger.post(tx, {
            kind: 'refund_returned',
            idempotencyKey: `refund-returned:${refund.reference}`,
            description: `Refund couldn't reach your card or account, so it's in your wallet: ${refund.reason}`,
            lines: [
              { account: { system: 'refunds_in_transit' }, amountKobo: refund.amountKobo },
              { account: { wallet: refund.userId }, amountKobo: -refund.amountKobo },
            ],
          });
          return set({
            ...details,
            status: 'failed',
            completedAt: new Date(),
            failureReason: 'Paystack could not refund',
          });
        case 'needs-attention':
          this.logger.error(
            `Refund ${reference} needs attention on the Paystack dashboard (customer details)`,
          );
          return set({
            ...details,
            status: 'needs_review',
            failureReason: 'Paystack needs the customer’s account details',
          });
        default:
          if (!['pending', 'processing'].includes(result.status)) {
            this.logger.warn(`Refund ${reference}: unexpected status ${result.status}`);
          }
          return set({ ...details, status: 'processing' });
      }
    });
  }

  /**
   * Retries refunds Paystack hasn't accepted yet, and checks ones it is processing (cards can
   * take days, so those are checked at most every 30 minutes).
   */
  async sweep(now = new Date()): Promise<{ checked: number }> {
    const due = await this.db
      .select({ id: refunds.id, reference: refunds.reference, status: refunds.status })
      .from(refunds)
      .where(
        or(
          and(
            eq(refunds.status, 'pending'),
            lt(refunds.updatedAt, new Date(now.getTime() - 60_000)),
          ),
          and(
            eq(refunds.status, 'processing'),
            lt(refunds.updatedAt, new Date(now.getTime() - 30 * 60_000)),
          ),
        ),
      )
      .orderBy(refunds.updatedAt)
      .limit(100);
    for (const r of due) {
      try {
        if (r.status === 'pending') await this.dispatch(r.id);
        // Applying a still-processing answer bumps updatedAt, spacing out the next check.
        else await this.refresh(r.reference);
      } catch (error) {
        this.logger.warn(`Refund sweep ${r.reference} failed: ${String(error)}`);
      }
    }
    return { checked: due.length };
  }
}
