import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type {
  AdminPaymentDto,
  AdminPayoutDto,
  AdminRefundDto,
  AdminSummaryDto,
  AdminUserDto,
  ReviewAction,
} from '@resell/shared';
import { and, asc, count, desc, eq, ilike, inArray, like, or } from 'drizzle-orm';
import { AuctionsService } from '../auctions/auctions.service.js';
import {
  bankAccounts,
  disputes,
  events,
  ledgerAccounts,
  listings,
  payments,
  payouts,
  refunds,
  users,
  type UserRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PayoutsService } from '../payments/payouts.service.js';
import { RefundsService } from '../payments/refunds.service.js';
import { DisputesQueries } from '../trust/disputes.queries.js';

const unprocessable = (errorCode: string, message: string) =>
  new UnprocessableEntityException({ message, errorCode });

/** Back-office operations. Every route reaching here is admin-only. */
@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly refunds: RefundsService,
    private readonly payouts: PayoutsService,
    private readonly auctions: AuctionsService,
    private readonly disputes: DisputesQueries,
  ) {}

  async summary(): Promise<AdminSummaryDto> {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    const [openDisputes, refundsNeedingReview, payoutsNeedingReview, paymentsNeedingReview] =
      await Promise.all([
        n(this.db.select({ n: count() }).from(disputes).where(eq(disputes.status, 'open'))),
        n(this.db.select({ n: count() }).from(refunds).where(eq(refunds.status, 'needs_review'))),
        n(this.db.select({ n: count() }).from(payouts).where(eq(payouts.status, 'needs_review'))),
        n(this.db.select({ n: count() }).from(payments).where(eq(payments.status, 'needs_review'))),
      ]);
    const system = await this.db
      .select({ code: ledgerAccounts.code, balance: ledgerAccounts.balanceKobo })
      .from(ledgerAccounts)
      .where(like(ledgerAccounts.code, 'system:%'));
    return {
      openDisputes,
      refundsNeedingReview,
      payoutsNeedingReview,
      paymentsNeedingReview,
      balances: Object.fromEntries(system.map((a) => [a.code.slice('system:'.length), a.balance])),
    };
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------

  async users(query: string | undefined): Promise<AdminUserDto[]> {
    const q = query?.trim();
    const rows = await this.db
      .select()
      .from(users)
      .where(
        q
          ? or(
              ilike(users.displayName, `%${escapeLike(q)}%`),
              ilike(users.email, `%${escapeLike(q)}%`),
              ilike(users.phone, `%${escapeLike(q)}%`),
              /^[0-9a-f-]{36}$/i.test(q) ? eq(users.id, q) : undefined,
            )
          : undefined,
      )
      .orderBy(desc(users.createdAt))
      .limit(50);
    return this.toAdminUsers(rows);
  }

  async user(id: string): Promise<AdminUserDto> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id));
    if (!row) throw new NotFoundException('User not found');
    return (await this.toAdminUsers([row]))[0]!;
  }

  /**
   * Signs the user out everywhere (sessions stop validating), takes down their listings
   * (auction bidders get their money back) and holds their unreleased sales in escrow until
   * an admin reinstates them or refunds the buyers through disputes.
   */
  async suspend(admin: UserRow, userId: string, reason: string): Promise<void> {
    if (admin.id === userId) throw unprocessable('suspend_self', "You can't suspend yourself");
    const refundIds = await this.db.transaction(async (tx) => {
      const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
      if (!user) throw new NotFoundException('User not found');
      if (user.role === 'admin') throw unprocessable('suspend_admin', "Admins can't be suspended");
      if (user.status === 'suspended') {
        throw new ConflictException({ message: 'Already suspended', errorCode: 'suspended' });
      }
      await tx
        .update(users)
        .set({ status: 'suspended', suspendedAt: new Date(), suspendedReason: reason })
        .where(eq(users.id, userId));

      const live = await tx
        .select({ listing: listings, eventName: events.name })
        .from(listings)
        .innerJoin(events, eq(events.id, listings.eventId))
        .where(and(eq(listings.sellerId, userId), inArray(listings.status, ['draft', 'active'])))
        .orderBy(asc(listings.id))
        .for('update', { of: listings });
      const ids: string[] = [];
      for (const { listing, eventName } of live) {
        if (listing.type === 'auction') {
          ids.push(
            ...(await this.auctions.cancelBids(
              tx,
              listing.id,
              `the auction for ${eventName} was cancelled`,
            )),
          );
        }
        await tx.update(listings).set({ status: 'cancelled' }).where(eq(listings.id, listing.id));
      }
      // Reserved listings have a buyer paying right now: that order completes or expires
      // normally, and its escrow stays held while the seller is suspended.
      return ids;
    });
    await this.auctions.dispatchRefunds(refundIds);
  }

  async reinstate(userId: string): Promise<void> {
    const [row] = await this.db
      .update(users)
      .set({ status: 'active', suspendedAt: null, suspendedReason: null })
      .where(and(eq(users.id, userId), eq(users.status, 'suspended')))
      .returning({ id: users.id });
    if (!row) throw new ConflictException({ message: 'Not suspended', errorCode: 'not_suspended' });
  }

  private async toAdminUsers(rows: UserRow[]): Promise<AdminUserDto[]> {
    const ids = rows.map((u) => u.id);
    const strikes = await this.disputes.strikes(ids);
    const wallets = ids.length
      ? await this.db
          .select({ code: ledgerAccounts.code, balance: ledgerAccounts.balanceKobo })
          .from(ledgerAccounts)
          .where(
            inArray(
              ledgerAccounts.code,
              ids.map((id) => `wallet:${id}`),
            ),
          )
      : [];
    const wallet = new Map(wallets.map((w) => [w.code.slice('wallet:'.length), w.balance]));
    return rows.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      email: u.email,
      phone: u.phone,
      role: u.role,
      status: u.status,
      suspendedReason: u.suspendedReason,
      strikes: strikes.get(u.id) ?? 0,
      walletKobo: wallet.get(u.id) ?? 0,
      createdAt: u.createdAt.toISOString(),
    }));
  }

  // -------------------------------------------------------------------------
  // Money needing a human
  // -------------------------------------------------------------------------

  async refundsForReview(): Promise<AdminRefundDto[]> {
    const rows = await this.db
      .select({
        refund: refunds,
        paymentReference: payments.reference,
        userName: users.displayName,
      })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .innerJoin(users, eq(users.id, refunds.userId))
      .where(eq(refunds.status, 'needs_review'))
      .orderBy(asc(refunds.updatedAt))
      .limit(200);
    return rows.map(({ refund: r, paymentReference, userName }) => ({
      id: r.id,
      reference: r.reference,
      paymentReference,
      userId: r.userId,
      userName,
      amountKobo: r.amountKobo,
      reason: r.reason,
      status: r.status,
      failureReason: r.failureReason,
      attempts: r.attempts,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async payoutsForReview(): Promise<AdminPayoutDto[]> {
    const rows = await this.db
      .select({ payout: payouts, account: bankAccounts, userName: users.displayName })
      .from(payouts)
      .innerJoin(bankAccounts, eq(bankAccounts.id, payouts.bankAccountId))
      .innerJoin(users, eq(users.id, payouts.userId))
      .where(eq(payouts.status, 'needs_review'))
      .orderBy(asc(payouts.updatedAt))
      .limit(200);
    return rows.map(({ payout: p, account: a, userName }) => ({
      id: p.id,
      reference: p.reference,
      userId: p.userId,
      userName,
      amountKobo: p.amountKobo,
      reason: p.reason,
      status: p.status,
      failureReason: p.failureReason,
      attempts: p.attempts,
      bank: `${a.bankName} ${a.accountNumber} (${a.accountName})`,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  async paymentsForReview(): Promise<AdminPaymentDto[]> {
    const rows = await this.db
      .select({ payment: payments, userName: users.displayName })
      .from(payments)
      .innerJoin(users, eq(users.id, payments.userId))
      .where(eq(payments.status, 'needs_review'))
      .orderBy(asc(payments.updatedAt))
      .limit(200);
    return rows.map(({ payment: p, userName }) => ({
      reference: p.reference,
      userId: p.userId,
      userName,
      purpose: p.purpose,
      amountKobo: p.amountKobo,
      failureReason: p.reviewReason,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  /**
   * retry: back to pending and dispatched again. The earlier attempt count is kept, so the
   * dispatcher first asks Paystack whether a previous attempt went through.
   * to_wallet: credit the user's wallet and close it as failed.
   */
  async reviewRefund(id: string, { action }: ReviewAction): Promise<void> {
    if (action === 'retry') {
      const [row] = await this.db
        .update(refunds)
        .set({ status: 'pending', failureReason: null })
        .where(and(eq(refunds.id, id), eq(refunds.status, 'needs_review')))
        .returning({ id: refunds.id });
      if (!row) throw notInReview();
      await this.refunds.dispatch(id);
      return;
    }
    await this.db.transaction(async (tx) => {
      const [refund] = await tx.select().from(refunds).where(eq(refunds.id, id)).for('update');
      if (refund?.status !== 'needs_review') throw notInReview();
      await this.ledger.post(tx, {
        kind: 'refund_returned',
        idempotencyKey: `refund-returned:${refund.reference}`,
        description: `Refund couldn't reach your card or account, so it's in your wallet: ${refund.reason}`,
        lines: [
          { account: { system: 'refunds_in_transit' }, amountKobo: refund.amountKobo },
          { account: { wallet: refund.userId }, amountKobo: -refund.amountKobo },
        ],
      });
      await tx
        .update(refunds)
        .set({
          status: 'failed',
          completedAt: new Date(),
          failureReason: 'Sent to wallet by admin',
        })
        .where(eq(refunds.id, id));
    });
    this.logger.log(`Refund ${id} sent to wallet by admin`);
  }

  async reviewPayout(id: string, { action }: ReviewAction): Promise<void> {
    if (action === 'retry') {
      const [row] = await this.db
        .update(payouts)
        .set({ status: 'pending', failureReason: null })
        .where(and(eq(payouts.id, id), eq(payouts.status, 'needs_review')))
        .returning({ id: payouts.id });
      if (!row) throw notInReview();
      await this.payouts.dispatch(id);
      return;
    }
    await this.db.transaction(async (tx) => {
      const [payout] = await tx.select().from(payouts).where(eq(payouts.id, id)).for('update');
      if (payout?.status !== 'needs_review') throw notInReview();
      await this.ledger.post(tx, {
        kind: 'payout_returned',
        idempotencyKey: `payout-returned:${payout.reference}`,
        description: `${payout.reason === 'sale' ? 'Payout' : 'Withdrawal'} returned to your wallet`,
        lines: [
          { account: { system: 'payouts_in_transit' }, amountKobo: payout.amountKobo },
          { account: { wallet: payout.userId }, amountKobo: -payout.amountKobo },
        ],
      });
      await tx
        .update(payouts)
        .set({
          status: 'failed',
          completedAt: new Date(),
          failureReason: 'Returned to wallet by admin',
        })
        .where(eq(payouts.id, id));
    });
    this.logger.log(`Payout ${id} returned to wallet by admin`);
  }
}

const notInReview = () =>
  new ConflictException({ message: 'Not waiting for review', errorCode: 'not_in_review' });

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
