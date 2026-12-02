import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  AUCTION_END_BEFORE_EVENT_MINUTES,
  AUCTION_SNIPE_WINDOW_MINUTES,
  BID_PAYMENT_WINDOW_MINUTES,
  RELEASE_HOURS_AFTER_EVENT,
  computeFees,
  formatNaira,
  type CheckoutDto,
  type PlaceBid,
} from '@resell/shared';
import { and, asc, desc, eq, gt, inArray, lt, ne } from 'drizzle-orm';
import { AppConfig } from '../config/config.service.js';
import {
  bidFundings,
  bidHistory,
  bids,
  events,
  listings,
  orders,
  payments,
  type BidRow,
  type EventRow,
  type ListingRow,
  type PaymentRow,
  type UserRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { InsufficientFundsError, LedgerService, type Tx } from '../ledger/ledger.service.js';
import { PaymentsService, receivedLines, type AfterCommit } from '../payments/payments.service.js';
import { RefundsService } from '../payments/refunds.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { messages } from '../notifications/messages.js';
import { shareBankAccount } from '../banking/linked-accounts.js';

const MINUTE = 60_000;

const unprocessable = (errorCode: string, message: string, extra: object = {}) =>
  new UnprocessableEntityException({ message, errorCode, ...extra });

interface Locked {
  listing: ListingRow;
  event: EventRow;
}

/**
 * Timed auctions. Each bidder has one bid per auction, backed by money held in `bid_holds`:
 * the bid plus the buyer fee. Raising pays only the difference, from the wallet or on
 * Paystack. Outbid bidders keep their money held (so raising stays cheap) until they withdraw
 * or the auction closes; then wallet money goes back to the wallet and Paystack payments are
 * refunded to the card or account they came from.
 *
 * Lock order everywhere: listing, then bid, then fundings.
 */
@Injectable()
export class AuctionsService implements OnModuleInit {
  private readonly logger = new Logger(AuctionsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
    private readonly refunds: RefundsService,
    private readonly notifications: NotificationsService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.payments.registerHandler('bid', {
      onPaymentSucceeded: (tx, payment, fee) => this.onPaymentSucceeded(tx, payment, fee),
    });
  }

  /** What holding a bid of `amount` costs: the bid plus the buyer fee. */
  required(amountKobo: number): number {
    return this.fees(amountKobo).buyerTotal;
  }

  async placeBid(
    user: UserRow,
    listingId: string,
    input: PlaceBid,
  ): Promise<{ checkout: CheckoutDto | null }> {
    const placed = await this.db.transaction(async (tx) => {
      const locked = await this.lockListing(tx, listingId);
      const { listing, event } = locked;
      if (listing.type !== 'auction') {
        throw unprocessable('listing_not_auction', 'This listing is sold at a fixed price');
      }
      if (listing.sellerId === user.id) {
        throw unprocessable('own_listing', "You can't bid on your own listing");
      }
      if (await shareBankAccount(tx, user.id, listing.sellerId)) {
        throw unprocessable(
          'linked_account',
          "You can't bid on this listing: your account is linked to the seller's",
        );
      }
      if (!isOpen(listing, event)) {
        throw new ConflictException({
          message: 'This auction has ended',
          errorCode: 'auction_closed',
        });
      }

      const bid = await this.lockBid(tx, listingId, user.id);
      // A new bid replaces any Paystack payment the bidder left unfinished. If that payment
      // completes anyway, it is refunded.
      await tx
        .update(bidFundings)
        .set({ status: 'void' })
        .where(and(eq(bidFundings.bidId, bid.id), eq(bidFundings.status, 'pending')));

      const minNext = this.minNext(listing, await this.leader(tx, listingId));
      if (input.amountKobo < minNext) {
        throw unprocessable('bid_too_low', `Bid at least ${formatNaira(minNext)}`, {
          minNextBidKobo: minNext,
        });
      }

      const base = heldOf(bid);
      const difference = this.required(input.amountKobo) - base;
      if (difference <= 0) {
        // Only possible if the buyer fee was lowered mid-auction: the money held already covers it.
        await this.raise(tx, locked, bid, input.amountKobo, base);
        return { payment: null };
      }

      if (input.method === 'wallet') {
        const [funding] = await tx
          .insert(bidFundings)
          .values({
            bidId: bid.id,
            source: 'wallet',
            status: 'held',
            amountKobo: difference,
            bidKobo: input.amountKobo,
            baseHeldKobo: base,
          })
          .returning();
        try {
          await this.ledger.post(tx, {
            kind: 'bid_hold',
            idempotencyKey: `bid-wallet:${funding!.id}`,
            description: `Bid held: ${event.name}`,
            lines: [
              { account: { wallet: user.id }, amountKobo: difference },
              { account: { system: 'bid_holds' }, amountKobo: -difference },
            ],
          });
        } catch (error) {
          if (error instanceof InsufficientFundsError) {
            throw unprocessable(
              'insufficient_wallet_balance',
              `This bid needs ${formatNaira(difference)} more. Top up your wallet or pay by card or transfer.`,
            );
          }
          throw error;
        }
        await this.raise(tx, locked, bid, input.amountKobo, base + difference);
        return { payment: null };
      }

      const payment = await this.payments.createPayment(tx, {
        userId: user.id,
        purpose: 'bid',
        amountKobo: difference,
        listingId,
      });
      await tx.insert(bidFundings).values({
        bidId: bid.id,
        source: 'paystack',
        status: 'pending',
        amountKobo: difference,
        bidKobo: input.amountKobo,
        baseHeldKobo: base,
        paymentId: payment.id,
        expiresAt: new Date(Date.now() + BID_PAYMENT_WINDOW_MINUTES * MINUTE),
      });
      return { payment };
    });

    if (!placed.payment) return { checkout: null };
    try {
      return { checkout: await this.payments.startCheckout(user, placed.payment) };
    } catch (error) {
      await this.db
        .update(bidFundings)
        .set({ status: 'void' })
        .where(
          and(eq(bidFundings.paymentId, placed.payment.id), eq(bidFundings.status, 'pending')),
        );
      throw error;
    }
  }

  /**
   * A Paystack payment for a bid succeeded. It raises the bid if nothing changed since it was
   * started (auction still open, same money held, still a valid bid); otherwise it is refunded.
   */
  private async onPaymentSucceeded(
    tx: Tx,
    payment: PaymentRow,
    feeKobo: number,
  ): Promise<void | AfterCommit> {
    if (!payment.listingId) throw new Error(`Bid payment ${payment.reference} has no listing`);
    const locked = await this.lockListing(tx, payment.listingId);
    const [ref] = await tx
      .select({ bidId: bidFundings.bidId })
      .from(bidFundings)
      .where(eq(bidFundings.paymentId, payment.id));
    if (!ref) throw new Error(`Bid payment ${payment.reference} has no funding`);
    const [bid] = await tx.select().from(bids).where(eq(bids.id, ref.bidId)).for('update');
    const [funding] = await tx
      .select()
      .from(bidFundings)
      .where(eq(bidFundings.paymentId, payment.id))
      .for('update');

    await this.ledger.post(tx, {
      kind: 'bid_hold',
      idempotencyKey: `payment:${payment.reference}`,
      description: `Bid held: ${locked.event.name}`,
      lines: receivedLines(payment, feeKobo, { system: 'bid_holds' }),
    });

    const open = isOpen(locked.listing, locked.event);
    const minNext = this.minNext(locked.listing, await this.leader(tx, locked.listing.id));
    const applies =
      funding!.status === 'pending' &&
      open &&
      heldOf(bid!) === funding!.baseHeldKobo &&
      funding!.bidKobo >= minNext;
    if (applies) {
      await tx.update(bidFundings).set({ status: 'held' }).where(eq(bidFundings.id, funding!.id));
      await this.raise(
        tx,
        locked,
        bid!,
        funding!.bidKobo,
        funding!.baseHeldKobo + funding!.amountKobo,
      );
      return;
    }

    const reason = !open
      ? `the auction for ${locked.event.name} had ended when your payment arrived`
      : funding!.status !== 'pending'
        ? `you replaced this bid on ${locked.event.name} before the payment arrived`
        : `someone outbid ${formatNaira(funding!.bidKobo)} on ${locked.event.name} before your payment arrived`;
    this.logger.log(`Bid payment ${payment.reference} refunded: ${reason}`);
    const refund = await this.refunds.create(tx, {
      payment,
      reason,
      from: { system: 'bid_holds' },
    });
    await tx
      .update(bidFundings)
      .set({ status: 'refunded', refundId: refund.id })
      .where(eq(bidFundings.id, funding!.id));
    return () => this.refunds.dispatch(refund.id);
  }

  /** An outbid bidder takes their money back. The leading bid can't be withdrawn. */
  async withdraw(userId: string, listingId: string): Promise<void> {
    const refundIds = await this.db.transaction(async (tx) => {
      const locked = await this.lockListing(tx, listingId);
      const [bid] = await tx
        .select()
        .from(bids)
        .where(and(eq(bids.listingId, listingId), eq(bids.bidderId, userId)))
        .for('update');
      if (!bid || bid.status !== 'active') {
        throw unprocessable('no_active_bid', "You don't have a bid on this auction");
      }
      if (!isOpen(locked.listing, locked.event)) {
        throw unprocessable(
          'auction_closing',
          'This auction has ended. Your money is returned automatically within a few minutes.',
        );
      }
      const leader = await this.leader(tx, listingId);
      if (leader?.id === bid.id) {
        throw unprocessable(
          'leading_bid_locked',
          "You're the highest bidder, so your bid can't be withdrawn",
        );
      }
      const ids = await this.release(tx, bid, `you withdrew your bid on ${locked.event.name}`);
      await tx.update(bids).set({ status: 'withdrawn', heldKobo: 0 }).where(eq(bids.id, bid.id));
      return ids;
    });
    await this.dispatchRefunds(refundIds);
  }

  /**
   * Closes auctions past their end time. The highest bid wins if it meets the reserve: its
   * held money becomes a paid order in escrow. Everyone else gets their money back.
   */
  async closeDue(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(
          eq(listings.type, 'auction'),
          eq(listings.status, 'active'),
          lt(listings.auctionEndsAt, now),
        ),
      )
      .orderBy(asc(listings.auctionEndsAt))
      .limit(100);
    let closed = 0;
    for (const { id } of due) {
      try {
        const refundIds = await this.db.transaction((tx) => this.close(tx, id));
        if (refundIds === null) continue;
        closed++;
        await this.dispatchRefunds(refundIds);
      } catch (error) {
        this.logger.error(
          `Closing auction ${id} failed`,
          error instanceof Error ? error.stack : error,
        );
      }
    }
    return closed;
  }

  /** Returns refunds to send, or null if the auction wasn't due after all. */
  private async close(tx: Tx, listingId: string): Promise<string[] | null> {
    const locked = await this.lockListing(tx, listingId);
    const { listing, event } = locked;
    if (listing.status !== 'active' || isOpen(listing, event, new Date())) return null;

    const leader = await this.leader(tx, listingId);
    const winner =
      leader && (listing.reservePriceKobo === null || leader.amountKobo >= listing.reservePriceKobo)
        ? leader
        : null;

    if (winner) {
      const fees = this.fees(winner.amountKobo);
      const [order] = await tx
        .insert(orders)
        .values({
          listingId,
          eventId: event.id,
          buyerId: winner.bidderId,
          sellerId: listing.sellerId,
          status: 'paid',
          paymentMethod: 'auction',
          priceKobo: winner.amountKobo,
          // The fee the winner agreed to when bidding (what's held beyond the bid).
          buyerFeeKobo: winner.heldKobo - winner.amountKobo,
          sellerFeeKobo: fees.sellerFee,
          totalKobo: winner.heldKobo,
          sellerPayoutKobo: fees.sellerPayout,
          paidAt: new Date(),
          releaseAt: new Date(event.startsAt.getTime() + RELEASE_HOURS_AFTER_EVENT * 3_600_000),
        })
        .returning();
      await this.ledger.post(tx, {
        kind: 'auction_win',
        idempotencyKey: `auction-win:${listingId}`,
        description: `Won at auction: ${event.name}`,
        lines: [
          { account: { system: 'bid_holds' }, amountKobo: winner.heldKobo },
          { account: { system: 'escrow' }, amountKobo: -winner.heldKobo },
        ],
      });
      await tx
        .update(bidFundings)
        .set({ status: 'applied' })
        .where(and(eq(bidFundings.bidId, winner.id), eq(bidFundings.status, 'held')));
      await tx
        .update(bids)
        .set({ status: 'won', orderId: order!.id })
        .where(eq(bids.id, winner.id));
      await tx.update(listings).set({ status: 'sold' }).where(eq(listings.id, listingId));
      await this.notifications.queue(
        tx,
        winner.bidderId,
        messages.auctionWon({
          orderId: order!.id,
          eventName: event.name,
          totalKobo: winner.heldKobo,
        }),
      );
      await this.notifications.queue(
        tx,
        listing.sellerId,
        messages.auctionEndedSeller({
          listingId,
          eventName: event.name,
          soldForKobo: winner.amountKobo,
          orderId: order!.id,
        }),
      );
    } else {
      await tx.update(listings).set({ status: 'expired' }).where(eq(listings.id, listingId));
      await this.notifications.queue(
        tx,
        listing.sellerId,
        messages.auctionEndedSeller({
          listingId,
          eventName: event.name,
          soldForKobo: null,
          orderId: null,
        }),
      );
    }

    const losers = await tx
      .select()
      .from(bids)
      .where(
        and(
          eq(bids.listingId, listingId),
          eq(bids.status, 'active'),
          ...(winner ? [ne(bids.id, winner.id)] : []),
        ),
      )
      .orderBy(asc(bids.id))
      .for('update');
    const refundIds: string[] = [];
    for (const bid of losers) {
      const reason =
        winner || !leader
          ? `you didn't win the auction for ${event.name}`
          : `the auction for ${event.name} ended below the seller's reserve`;
      refundIds.push(...(await this.release(tx, bid, reason)));
      await tx.update(bids).set({ status: 'lost', heldKobo: 0 }).where(eq(bids.id, bid.id));
    }
    await this.notifications.queue(
      tx,
      losers.map((b) => b.bidderId),
      messages.auctionLost({ listingId, eventName: event.name }),
    );
    const allBids = tx.select({ id: bids.id }).from(bids).where(eq(bids.listingId, listingId));
    await tx
      .update(bidFundings)
      .set({ status: 'void' })
      .where(and(inArray(bidFundings.bidId, allBids), eq(bidFundings.status, 'pending')));
    return refundIds;
  }

  /**
   * Pending Paystack payments past their window: checked with Paystack first (a transfer may
   * just have landed), then voided. A voided payment that completes later is refunded.
   */
  async expirePendingFundings(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: bidFundings.id, reference: payments.reference })
      .from(bidFundings)
      .innerJoin(payments, eq(payments.id, bidFundings.paymentId))
      .where(and(eq(bidFundings.status, 'pending'), lt(bidFundings.expiresAt, now)))
      .orderBy(asc(bidFundings.expiresAt))
      .limit(200);
    let expired = 0;
    for (const f of due) {
      try {
        await this.payments.refresh(f.reference);
        const voided = await this.db
          .update(bidFundings)
          .set({ status: 'void' })
          .where(and(eq(bidFundings.id, f.id), eq(bidFundings.status, 'pending')))
          .returning({ id: bidFundings.id });
        expired += voided.length;
      } catch (error) {
        this.logger.warn(`Expiring bid payment ${f.reference} failed: ${String(error)}`);
      }
    }
    return expired;
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** Sets a bid's new amount and records it; extends the auction against last-second bids. */
  private async raise(
    tx: Tx,
    { listing, event }: Locked,
    bid: BidRow,
    amountKobo: number,
    heldKobo: number,
  ): Promise<void> {
    const now = new Date();
    const previous = await this.leader(tx, listing.id);
    await tx
      .update(bids)
      .set({ status: 'active', amountKobo, heldKobo, amountSetAt: now })
      .where(eq(bids.id, bid.id));
    const [step] = await tx
      .insert(bidHistory)
      .values({
        listingId: listing.id,
        bidderId: bid.bidderId,
        amountKobo,
        createdAt: now,
      })
      .returning({ id: bidHistory.id });
    // Raises are only accepted at or above the minimum next bid, so a different leader
    // before this bid has just been overtaken.
    if (previous && previous.bidderId !== bid.bidderId) {
      await this.notifications.queue(
        tx,
        previous.bidderId,
        messages.outbid({
          listingId: listing.id,
          eventName: event.name,
          newBidKobo: amountKobo,
          stepKey: String(step!.id),
        }),
      );
    }

    const window = AUCTION_SNIPE_WINDOW_MINUTES * MINUTE;
    const endsAt = listing.auctionEndsAt!.getTime();
    if (endsAt - now.getTime() < window) {
      const latest = event.startsAt.getTime() - AUCTION_END_BEFORE_EVENT_MINUTES * MINUTE;
      const extended = Math.min(now.getTime() + window, latest);
      if (extended > endsAt) {
        await tx
          .update(listings)
          .set({ auctionEndsAt: new Date(extended) })
          .where(eq(listings.id, listing.id));
      }
    }
  }

  /**
   * Gives back a bid's held money: wallet fundings to the wallet now, Paystack fundings as
   * refunds (returned ids, to dispatch after commit).
   */
  private async release(tx: Tx, bid: BidRow, reason: string): Promise<string[]> {
    const held = await tx
      .select({ funding: bidFundings, payment: payments })
      .from(bidFundings)
      .leftJoin(payments, eq(payments.id, bidFundings.paymentId))
      .where(and(eq(bidFundings.bidId, bid.id), eq(bidFundings.status, 'held')))
      .orderBy(asc(bidFundings.createdAt))
      .for('update', { of: bidFundings });
    const refundIds: string[] = [];
    for (const { funding, payment } of held) {
      if (funding.source === 'wallet') {
        await this.ledger.post(tx, {
          kind: 'bid_release',
          idempotencyKey: `bid-release:${funding.id}`,
          description: `Bid money returned: ${reason}`,
          lines: [
            { account: { system: 'bid_holds' }, amountKobo: funding.amountKobo },
            { account: { wallet: bid.bidderId }, amountKobo: -funding.amountKobo },
          ],
        });
        await tx
          .update(bidFundings)
          .set({ status: 'released' })
          .where(eq(bidFundings.id, funding.id));
      } else {
        const refund = await this.refunds.create(tx, {
          payment: payment!,
          reason,
          from: { system: 'bid_holds' },
        });
        await tx
          .update(bidFundings)
          .set({ status: 'refunded', refundId: refund.id })
          .where(eq(bidFundings.id, funding.id));
        refundIds.push(refund.id);
      }
    }
    return refundIds;
  }

  /**
   * Ends an auction early with no winner (the seller was suspended): every bidder gets their
   * money back. The caller locks the listing and sets its status; dispatch the returned
   * refund ids after commit.
   */
  async cancelBids(tx: Tx, listingId: string, reason: string): Promise<string[]> {
    const active = await tx
      .select()
      .from(bids)
      .where(and(eq(bids.listingId, listingId), eq(bids.status, 'active')))
      .orderBy(asc(bids.id))
      .for('update');
    const refundIds: string[] = [];
    for (const bid of active) {
      refundIds.push(...(await this.release(tx, bid, reason)));
      await tx.update(bids).set({ status: 'lost', heldKobo: 0 }).where(eq(bids.id, bid.id));
    }
    const allBids = tx.select({ id: bids.id }).from(bids).where(eq(bids.listingId, listingId));
    await tx
      .update(bidFundings)
      .set({ status: 'void' })
      .where(and(inArray(bidFundings.bidId, allBids), eq(bidFundings.status, 'pending')));
    return refundIds;
  }

  async dispatchRefunds(ids: string[]): Promise<void> {
    for (const id of ids) await this.refunds.dispatch(id);
  }

  /** The highest active bid; the earlier one wins a tie. */
  async leader(tx: Tx | Database, listingId: string): Promise<BidRow | null> {
    const [row] = await tx
      .select()
      .from(bids)
      .where(and(eq(bids.listingId, listingId), eq(bids.status, 'active'), gt(bids.amountKobo, 0)))
      .orderBy(desc(bids.amountKobo), asc(bids.amountSetAt))
      .limit(1);
    return row ?? null;
  }

  minNext(listing: ListingRow, leader: BidRow | null): number {
    return leader ? leader.amountKobo + listing.minIncrementKobo! : listing.startPriceKobo!;
  }

  private fees(price: number) {
    return computeFees(price, {
      sellerBps: this.config.get('FEE_SELLER_BPS'),
      buyerBps: this.config.get('FEE_BUYER_BPS'),
    });
  }

  private async lockBid(tx: Tx, listingId: string, bidderId: string): Promise<BidRow> {
    await tx.insert(bids).values({ listingId, bidderId }).onConflictDoNothing();
    const [bid] = await tx
      .select()
      .from(bids)
      .where(and(eq(bids.listingId, listingId), eq(bids.bidderId, bidderId)))
      .for('update');
    return bid!;
  }

  private async lockListing(tx: Tx, listingId: string): Promise<Locked> {
    const [row] = await tx
      .select({ listing: listings, event: events })
      .from(listings)
      .innerJoin(events, eq(events.id, listings.eventId))
      .where(eq(listings.id, listingId))
      .for('update', { of: listings });
    if (!row) throw new NotFoundException('Listing not found');
    return row;
  }
}

/** Money behind a bid that counts towards raising it. */
const heldOf = (bid: BidRow) => (bid.status === 'active' ? bid.heldKobo : 0);

/** Bids are accepted while the auction is active, before its end and before the event. */
export function isOpen(listing: ListingRow, event: EventRow, now = new Date()): boolean {
  return (
    listing.type === 'auction' &&
    listing.status === 'active' &&
    listing.auctionEndsAt !== null &&
    listing.auctionEndsAt.getTime() > now.getTime() &&
    event.startsAt.getTime() > now.getTime()
  );
}
