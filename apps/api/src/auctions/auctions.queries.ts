import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { AuctionDto, MyBidDto, MyBidListItemDto } from '@resell/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import { AppConfig } from '../config/config.service.js';
import {
  bidFundings,
  bidHistory,
  bids,
  events,
  listings,
  payments,
  refunds,
  type BidRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { ListingsQueries, toPublicListing } from '../listings/listings.queries.js';
import { AuctionsService, isOpen } from './auctions.service.js';

const HISTORY_LIMIT = 30;

@Injectable()
export class AuctionsQueries {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly auctions: AuctionsService,
    private readonly listingsQueries: ListingsQueries,
    private readonly config: AppConfig,
  ) {}

  /** The public state of an auction, plus the viewer's own bid when signed in. */
  async auction(listingId: string, viewerId: string | null): Promise<AuctionDto> {
    const [row] = await this.db
      .select({ listing: listings, event: events })
      .from(listings)
      .innerJoin(events, eq(events.id, listings.eventId))
      .where(eq(listings.id, listingId));
    const visible =
      row?.listing.type === 'auction' &&
      (['active', 'sold', 'expired'].includes(row.listing.status) ||
        row.listing.sellerId === viewerId);
    if (!row || !visible) throw new NotFoundException('Auction not found');
    const { listing, event } = row;

    const leader = await this.auctions.leader(this.db, listingId);
    const [winner] =
      listing.status === 'sold'
        ? await this.db
            .select()
            .from(bids)
            .where(and(eq(bids.listingId, listingId), eq(bids.status, 'won')))
        : [];
    const top = winner ?? leader;

    // Every step, oldest first, so bidders get stable numbers by first bid.
    const steps = await this.db
      .select()
      .from(bidHistory)
      .where(eq(bidHistory.listingId, listingId))
      .orderBy(asc(bidHistory.id));
    const alias = new Map<string, number>();
    for (const s of steps) if (!alias.has(s.bidderId)) alias.set(s.bidderId, alias.size + 1);

    return {
      listingId,
      status: isOpen(listing, event) ? 'open' : 'ended',
      endsAt: listing.auctionEndsAt!.toISOString(),
      startPriceKobo: listing.startPriceKobo!,
      minIncrementKobo: listing.minIncrementKobo!,
      currentBidKobo: top?.amountKobo ?? null,
      minNextBidKobo: this.auctions.minNext(listing, leader),
      bidCount: steps.length,
      bidderCount: alias.size,
      reserveMet:
        listing.reservePriceKobo === null
          ? null
          : (top?.amountKobo ?? 0) >= listing.reservePriceKobo,
      buyerFeeBps: this.config.get('FEE_BUYER_BPS'),
      history: steps
        .slice(-HISTORY_LIMIT)
        .reverse()
        .map((s) => ({
          bidder: `Bidder ${alias.get(s.bidderId)}`,
          amountKobo: s.amountKobo,
          mine: s.bidderId === viewerId,
          createdAt: s.createdAt.toISOString(),
        })),
      myBid: viewerId ? await this.myBid(listingId, viewerId, leader) : null,
    };
  }

  async myBids(userId: string): Promise<MyBidListItemDto[]> {
    const rows = await this.db
      .select()
      .from(bids)
      .where(eq(bids.bidderId, userId))
      .orderBy(desc(bids.updatedAt))
      .limit(50);
    const items: MyBidListItemDto[] = [];
    for (const bid of rows) {
      const view = await this.listingsQueries.view(bid.listingId);
      if (!view) continue;
      const leader = await this.auctions.leader(this.db, bid.listingId);
      items.push({
        listing: toPublicListing(view),
        myBid: (await this.myBid(bid.listingId, userId, leader, bid))!,
        currentBidKobo:
          view.listing.status === 'sold' ? bid.amountKobo : (leader?.amountKobo ?? null),
      });
    }
    return items;
  }

  private async myBid(
    listingId: string,
    userId: string,
    leader: BidRow | null,
    known?: BidRow,
  ): Promise<MyBidDto | null> {
    const bid =
      known ??
      (
        await this.db
          .select()
          .from(bids)
          .where(and(eq(bids.listingId, listingId), eq(bids.bidderId, userId)))
      )[0];
    if (!bid) return null;
    const fundings = await this.db
      .select({ funding: bidFundings, payment: payments, refundStatus: refunds.status })
      .from(bidFundings)
      .leftJoin(payments, eq(payments.id, bidFundings.paymentId))
      .leftJoin(refunds, eq(refunds.id, bidFundings.refundId))
      .where(eq(bidFundings.bidId, bid.id))
      .orderBy(desc(bidFundings.createdAt));
    const pending = fundings.find(
      (f) => f.funding.status === 'pending' && f.payment?.status === 'pending',
    );
    return {
      status: bid.status,
      amountKobo: bid.amountKobo,
      heldKobo: bid.heldKobo,
      leading: leader?.id === bid.id,
      pendingPayment: pending
        ? {
            reference: pending.payment!.reference,
            amountKobo: pending.funding.amountKobo,
            bidKobo: pending.funding.bidKobo,
            checkoutUrl: pending.payment!.authorizationUrl,
            expiresAt: pending.funding.expiresAt!.toISOString(),
          }
        : null,
      fundings: fundings
        .filter((f) => f.funding.status !== 'void' && f.funding.status !== 'pending')
        .map((f) => ({
          id: f.funding.id,
          source: f.funding.source,
          status: f.funding.status,
          amountKobo: f.funding.amountKobo,
          refundStatus: f.refundStatus,
          createdAt: f.funding.createdAt.toISOString(),
        })),
      orderId: bid.orderId,
    };
  }
}
