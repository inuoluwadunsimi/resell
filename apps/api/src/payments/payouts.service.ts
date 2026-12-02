import { randomInt } from 'node:crypto';
import { Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  TOPUP_WITHDRAWAL_HOLD_DAYS,
  type PayoutDto,
  type PayoutReason,
  type Withdraw,
} from '@resell/shared';
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import { UpstreamError } from '../common/http.js';
import {
  bankAccounts,
  payments,
  payouts,
  type BankAccountRow,
  type PayoutRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { LedgerService, type Executor, type Posting, type Tx } from '../ledger/ledger.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { messages } from '../notifications/messages.js';
import { PaystackClient, type PaystackTransfer } from '../paystack/paystack.client.js';

export const PAYOUT_REFERENCE_PREFIX = 'po_';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const MAX_ATTEMPTS = 5;

export function newPayoutReference(): string {
  let ref = PAYOUT_REFERENCE_PREFIX;
  for (let i = 0; i < 20; i++) ref += ALPHABET[randomInt(ALPHABET.length)];
  return ref;
}

/** Paystack's NGN transfer fee, used when the transfer doesn't report what it was charged. */
export function estimateTransferFee(amountKobo: number): number {
  if (amountKobo <= 500_000) return 1_000;
  if (amountKobo <= 5_000_000) return 2_500;
  return 5_000;
}

const FINAL = ['succeeded', 'failed', 'reversed', 'needs_review'] as const;
const IN_FLIGHT = ['pending', 'received', 'processing', 'queued'];

const unprocessable = (errorCode: string, message: string) =>
  new UnprocessableEntityException({ message, errorCode });

/**
 * Money out through Paystack Transfers: seller earnings and wallet withdrawals.
 *
 * The wallet is debited into `payouts_in_transit` when the payout is created. Paystack's
 * answer (direct, webhook or reconciler) then settles it once: success moves the money out of
 * our Paystack balance; failure or reversal puts it back in the wallet.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly paystack: PaystackClient,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
  ) {}

  /** What the user may withdraw: balance less top-ups still inside the hold period. */
  async withdrawable(userId: string, tx: Executor = this.db, balance?: number): Promise<number> {
    const current = balance ?? (await this.ledger.walletBalance(userId, tx));
    const since = new Date(Date.now() - TOPUP_WITHDRAWAL_HOLD_DAYS * 24 * 3_600_000);
    const [row] = await tx
      .select({ held: sql<string>`coalesce(sum(${payments.amountKobo}), 0)` })
      .from(payments)
      .where(
        and(
          eq(payments.userId, userId),
          eq(payments.purpose, 'wallet_topup'),
          eq(payments.status, 'succeeded'),
          gt(payments.paidAt, since),
        ),
      );
    return Math.max(0, current - Number(row?.held ?? 0));
  }

  async withdraw(userId: string, input: Withdraw): Promise<PayoutDto> {
    const payout = await this.db.transaction(async (tx) => {
      const balance = await this.ledger.lockWallet(tx, userId);
      const available = await this.withdrawable(userId, tx, balance);
      if (input.amountKobo > available) {
        throw unprocessable(
          available < balance ? 'withdrawal_on_hold' : 'insufficient_wallet_balance',
          available < balance
            ? `Top-ups can be withdrawn ${TOPUP_WITHDRAWAL_HOLD_DAYS} days after they're made. You can withdraw up to ₦${(available / 100).toLocaleString('en-NG')} now.`
            : 'Your wallet balance is too low for this withdrawal',
        );
      }
      const created = await this.create(tx, {
        userId,
        amountKobo: input.amountKobo,
        reason: 'withdrawal',
        bankAccountId: input.bankAccountId,
      });
      if (!created) {
        throw unprocessable('payout_account_required', 'Add a bank account to withdraw to');
      }
      return created;
    });
    await this.dispatch(payout.id);
    return this.dtoFor(payout.id);
  }

  /**
   * Creates a payout and debits the wallet, in the caller's transaction. Call `dispatch` after
   * the transaction commits. Returns null when the user has no usable bank account.
   */
  async create(
    tx: Tx,
    input: {
      userId: string;
      amountKobo: number;
      reason: PayoutReason;
      orderId?: string;
      bankAccountId?: string;
    },
  ): Promise<PayoutRow | null> {
    const [account] = await tx
      .select()
      .from(bankAccounts)
      .where(
        and(
          eq(bankAccounts.userId, input.userId),
          isNull(bankAccounts.deletedAt),
          input.bankAccountId
            ? eq(bankAccounts.id, input.bankAccountId)
            : eq(bankAccounts.isDefault, true),
        ),
      )
      .limit(1);
    if (!account) return null;

    const [payout] = await tx
      .insert(payouts)
      .values({
        reference: newPayoutReference(),
        userId: input.userId,
        bankAccountId: account.id,
        reason: input.reason,
        orderId: input.orderId,
        amountKobo: input.amountKobo,
      })
      .returning();
    await this.ledger.post(tx, {
      kind: 'payout',
      idempotencyKey: `payout:${payout!.reference}`,
      description: `${input.reason === 'sale' ? 'Payout' : 'Withdrawal'} to ${describe(account)}`,
      lines: [
        { account: { wallet: input.userId }, amountKobo: input.amountKobo },
        { account: { system: 'payouts_in_transit' }, amountKobo: -input.amountKobo },
      ],
    });
    return payout!;
  }

  /**
   * Sends a pending payout to Paystack. Safe to call repeatedly: a retry first asks Paystack
   * whether the earlier attempt went through. Errors are recorded, not thrown; the reconciler
   * retries.
   */
  async dispatch(id: string): Promise<void> {
    const [payout] = await this.db
      .select({ payout: payouts, recipient: bankAccounts.paystackRecipientCode })
      .from(payouts)
      .innerJoin(bankAccounts, eq(bankAccounts.id, payouts.bankAccountId))
      .where(eq(payouts.id, id));
    if (!payout || payout.payout.status !== 'pending') return;
    const { reference, amountKobo, attempts } = payout.payout;

    try {
      if (attempts > 0) {
        const existing = await this.paystack.verifyTransfer(reference);
        if (existing) {
          await this.apply(reference, existing);
          return;
        }
      }
      const claimed = await this.db
        .update(payouts)
        .set({ attempts: sql`${payouts.attempts} + 1` })
        .where(
          and(eq(payouts.id, id), eq(payouts.status, 'pending'), eq(payouts.attempts, attempts)),
        )
        .returning({ id: payouts.id });
      if (!claimed.length) return; // someone else is dispatching it
      const transfer = await this.paystack.initiateTransfer({
        amountKobo,
        recipientCode: payout.recipient,
        reference,
        reason: payout.payout.reason === 'sale' ? 'Resell ticket sale' : 'Resell withdrawal',
      });
      await this.apply(reference, transfer);
    } catch (error) {
      const message =
        error instanceof UpstreamError
          ? `Paystack ${error.status}: ${JSON.stringify(error.body)?.slice(0, 300)}`
          : String(error);
      this.logger.warn(`Payout ${reference} attempt failed: ${message}`);
      const giveUp = attempts + 1 >= MAX_ATTEMPTS;
      await this.db
        .update(payouts)
        .set({
          failureReason: message.slice(0, 500),
          ...(giveUp ? { status: 'needs_review' as const } : {}),
        })
        .where(and(eq(payouts.id, id), eq(payouts.status, 'pending')));
      if (giveUp)
        this.logger.error(`Payout ${reference} needs review after ${MAX_ATTEMPTS} attempts`);
    }
  }

  async refresh(reference: string): Promise<PayoutRow | null> {
    const transfer = await this.paystack.verifyTransfer(reference);
    if (!transfer) {
      const [row] = await this.db.select().from(payouts).where(eq(payouts.reference, reference));
      return row ?? null;
    }
    return this.apply(reference, transfer);
  }

  /** Applies Paystack's view of a transfer, once. */
  async apply(reference: string, transfer: PaystackTransfer): Promise<PayoutRow | null> {
    return this.db.transaction(async (tx) => {
      const [payout] = await tx
        .select()
        .from(payouts)
        .where(eq(payouts.reference, reference))
        .for('update');
      if (!payout) return null;
      const set = (values: Partial<PayoutRow>) =>
        tx
          .update(payouts)
          .set(values)
          .where(eq(payouts.id, payout.id))
          .returning()
          .then((r) => r[0]!);

      if ((FINAL as readonly string[]).includes(payout.status)) {
        if (payout.status === 'succeeded' && transfer.status === 'reversed') {
          this.logger.error(`Payout ${reference} was reversed after succeeding`);
          return set({ status: 'needs_review', failureReason: 'Reversed after success' });
        }
        return payout;
      }

      if (transfer.amount !== payout.amountKobo) {
        this.logger.error(`Payout ${reference} amount mismatch: Paystack ${transfer.amount}`);
        return set({ status: 'needs_review', failureReason: `Paystack amount ${transfer.amount}` });
      }

      const code = transfer.transfer_code ?? payout.paystackTransferCode;
      switch (transfer.status) {
        case 'success': {
          const feeKobo = transfer.fee_charged ?? estimateTransferFee(payout.amountKobo);
          await this.ledger.post(tx, settledPosting(payout, feeKobo));
          return set({
            status: 'succeeded',
            feeKobo,
            paystackTransferCode: code,
            completedAt: new Date(),
            failureReason: null,
          });
        }
        case 'failed':
        case 'reversed':
        case 'abandoned':
        case 'blocked':
        case 'rejected': {
          await this.ledger.post(tx, returnedPosting(payout));
          await this.notifications.queue(
            tx,
            payout.userId,
            messages.payoutReturned({ reference: payout.reference, amountKobo: payout.amountKobo }),
          );
          return set({
            status: transfer.status === 'reversed' ? 'reversed' : 'failed',
            paystackTransferCode: code,
            completedAt: new Date(),
            failureReason: transfer.reason ?? `Paystack ${transfer.status}`,
          });
        }
        case 'otp':
          this.logger.error(
            `Payout ${reference} is waiting for an OTP: disable transfer OTP on the Paystack dashboard`,
          );
          return set({
            status: 'needs_review',
            paystackTransferCode: code,
            failureReason: 'Transfer OTP is enabled on the Paystack account',
          });
        default:
          if (!IN_FLIGHT.includes(transfer.status)) {
            this.logger.warn(`Payout ${reference}: unexpected transfer status ${transfer.status}`);
          }
          return set({ status: 'processing', paystackTransferCode: code });
      }
    });
  }

  /** Retries pending payouts and checks ones Paystack is still processing. */
  async sweep(now = new Date()): Promise<{ checked: number }> {
    const due = await this.db
      .select({ id: payouts.id, reference: payouts.reference, status: payouts.status })
      .from(payouts)
      .where(
        and(
          inArray(payouts.status, ['pending', 'processing']),
          lt(payouts.updatedAt, new Date(now.getTime() - 60_000)),
        ),
      )
      .orderBy(payouts.updatedAt)
      .limit(100);
    for (const p of due) {
      try {
        if (p.status === 'pending') await this.dispatch(p.id);
        else await this.refresh(p.reference);
      } catch (error) {
        this.logger.warn(`Payout sweep ${p.reference} failed: ${String(error)}`);
      }
    }
    return { checked: due.length };
  }

  async listForUser(userId: string, limit = 20): Promise<PayoutDto[]> {
    const rows = await this.db
      .select({ payout: payouts, account: bankAccounts })
      .from(payouts)
      .innerJoin(bankAccounts, eq(bankAccounts.id, payouts.bankAccountId))
      .where(eq(payouts.userId, userId))
      .orderBy(desc(payouts.createdAt))
      .limit(limit);
    return rows.map((r) => toPayoutDto(r.payout, r.account));
  }

  private async dtoFor(id: string): Promise<PayoutDto> {
    const [row] = await this.db
      .select({ payout: payouts, account: bankAccounts })
      .from(payouts)
      .innerJoin(bankAccounts, eq(bankAccounts.id, payouts.bankAccountId))
      .where(eq(payouts.id, id));
    return toPayoutDto(row!.payout, row!.account);
  }
}

const describe = (a: BankAccountRow) => `${a.bankName} ••${a.accountNumber.slice(-4)}`;

function toPayoutDto(p: PayoutRow, a: BankAccountRow): PayoutDto {
  return {
    id: p.id,
    reason: p.reason,
    // Processing details aren't the user's concern.
    status: p.status,
    amountKobo: p.amountKobo,
    bankName: a.bankName,
    accountNumberLast4: a.accountNumber.slice(-4),
    createdAt: p.createdAt.toISOString(),
    completedAt: p.completedAt?.toISOString() ?? null,
  };
}

function settledPosting(p: PayoutRow, feeKobo: number): Posting {
  return {
    kind: 'payout_settled',
    idempotencyKey: `payout-settled:${p.reference}`,
    description: 'Transfer completed',
    lines: [
      { account: { system: 'payouts_in_transit' }, amountKobo: p.amountKobo },
      { account: { system: 'paystack_fees' }, amountKobo: feeKobo },
      { account: { system: 'paystack_balance' }, amountKobo: -(p.amountKobo + feeKobo) },
    ],
  };
}

function returnedPosting(p: PayoutRow): Posting {
  return {
    kind: 'payout_returned',
    idempotencyKey: `payout-returned:${p.reference}`,
    description: `${p.reason === 'sale' ? 'Payout' : 'Withdrawal'} returned to your wallet`,
    lines: [
      { account: { system: 'payouts_in_transit' }, amountKobo: p.amountKobo },
      { account: { wallet: p.userId }, amountKobo: -p.amountKobo },
    ],
  };
}
