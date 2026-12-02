import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type {
  ListingSaleDto,
  PublicListingDto,
  SellerListingDto,
  TicketAssetDto,
} from '@resell/shared';
import { and, asc, desc, eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import {
  bidHistory,
  bids,
  disputes,
  events,
  ratings,
  listings,
  orders,
  ticketAssets,
  users,
  type EventRow,
  type ListingRow,
  type TicketAssetRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { toEventDto } from '../events/events.service.js';
import { liveListing, upcomingEvent } from './listing-conditions.js';

interface ListingView {
  listing: ListingRow;
  event: EventRow;
  sellerName: string | null;
  sellerRating: number | null;
  sellerRatingCount: number;
  sellerSales: number;
  verified: boolean;
  currentBid: number | null;
  bidCount: number;
}

export function toPublicListing({
  listing: l,
  event,
  sellerName,
  sellerRating,
  sellerRatingCount,
  sellerSales,
  verified,
  currentBid,
  bidCount,
}: ListingView): PublicListingDto {
  return {
    id: l.id,
    type: l.type,
    status: l.status,
    event: toEventDto(event),
    seller: {
      id: l.sellerId,
      displayName: sellerName?.trim() || 'Resell seller',
      rating: sellerRating,
      ratingCount: sellerRatingCount,
      salesCount: sellerSales,
    },
    ticketCount: l.ticketCount,
    ticketType: l.ticketType,
    seatInfo: l.seatInfo,
    faceValueKobo: l.faceValueKobo,
    description: l.description,
    priceKobo: l.priceKobo,
    startPriceKobo: l.startPriceKobo,
    minIncrementKobo: l.minIncrementKobo,
    hasReserve: l.reservePriceKobo !== null,
    auctionEndsAt: l.auctionEndsAt?.toISOString() ?? null,
    currentBidKobo: currentBid,
    bidCount,
    publishedAt: l.publishedAt?.toISOString() ?? null,
    ticketsVerified: verified,
  };
}

export function toTicketAsset(a: TicketAssetRow): TicketAssetDto {
  return {
    id: a.id,
    position: a.position,
    contentType: a.contentType,
    sizeBytes: a.sizeBytes,
    barcodeDetected: a.barcodeDetected,
    createdAt: a.createdAt.toISOString(),
  };
}

/** A seller's average rating, rating count and completed sales, as select columns. */
export function sellerStatsColumns(sellerId: AnyColumn | SQL) {
  return {
    sellerRating: sql<
      number | null
    >`(select round(avg(r.score)::numeric, 1) from ${ratings} r where r.seller_id = ${sellerId})`.mapWith(
      (v: string | null) => (v === null ? null : Number(v)),
    ),
    sellerRatingCount:
      sql<number>`(select count(*) from ${ratings} r where r.seller_id = ${sellerId})`.mapWith(
        Number,
      ),
    sellerSales:
      sql<number>`(select count(*) from ${orders} o where o.seller_id = ${sellerId} and o.status = 'completed')`.mapWith(
        Number,
      ),
  };
}

/** Read models for listings (public and seller views). */
@Injectable()
export class ListingsQueries {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  private async views(where: SQL | undefined, order: SQL[]): Promise<ListingView[]> {
    return this.db
      .select({
        listing: listings,
        event: events,
        sellerName: users.displayName,
        ...sellerStatsColumns(listings.sellerId),
        // Verified when every uploaded ticket file had a readable barcode.
        verified: sql<boolean>`coalesce((select bool_and(a.barcode_detected) from ${ticketAssets} a where a.listing_id = ${listings.id}), false)`,
        currentBid: sql<
          number | null
        >`(select max(b.amount_kobo) from ${bids} b where b.listing_id = ${listings.id} and b.status in ('active', 'won'))`.mapWith(
          Number,
        ),
        bidCount:
          sql<number>`(select count(*) from ${bidHistory} h where h.listing_id = ${listings.id})`.mapWith(
            Number,
          ),
      })
      .from(listings)
      .innerJoin(events, eq(events.id, listings.eventId))
      .innerJoin(users, eq(users.id, listings.sellerId))
      .where(where)
      .orderBy(...order);
  }

  async liveForEvent(eventId: string): Promise<PublicListingDto[]> {
    const rows = await this.views(
      and(eq(listings.eventId, eventId), liveListing(), upcomingEvent()),
      [
        asc(sql`coalesce(${listings.priceKobo}, ${listings.startPriceKobo})`),
        asc(listings.publishedAt),
      ],
    );
    return rows.map(toPublicListing);
  }

  async view(id: string): Promise<ListingView | undefined> {
    const [row] = await this.views(eq(listings.id, id), []);
    return row;
  }

  async sellerView(id: string): Promise<SellerListingDto | undefined> {
    const view = await this.view(id);
    if (!view) return undefined;
    const assets = await this.db
      .select()
      .from(ticketAssets)
      .where(eq(ticketAssets.listingId, id))
      .orderBy(asc(ticketAssets.position));
    const sales = await this.sales([id]);
    return this.toSeller(view, assets, sales.get(id) ?? null);
  }

  /** Live orders (awaiting payment, paid, completed) by listing. */
  private async sales(listingIds: string[]): Promise<Map<string, ListingSaleDto>> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(
        and(
          inArray(orders.listingId, listingIds),
          inArray(orders.status, ['awaiting_payment', 'paid', 'completed', 'refunded']),
        ),
      )
      .orderBy(asc(orders.createdAt));
    const open = new Set(
      rows.length
        ? (
            await this.db
              .select({ orderId: disputes.orderId })
              .from(disputes)
              .where(
                and(
                  inArray(
                    disputes.orderId,
                    rows.map((o) => o.id),
                  ),
                  eq(disputes.status, 'open'),
                ),
              )
          ).map((d) => d.orderId)
        : [],
    );
    return new Map(
      rows.map((o) => [
        o.listingId,
        {
          orderId: o.id,
          status: o.status,
          disputed: open.has(o.id),
          sellerPayoutKobo: o.sellerPayoutKobo,
          paidAt: o.paidAt?.toISOString() ?? null,
          releaseAt: o.releaseAt?.toISOString() ?? null,
          completedAt: o.completedAt?.toISOString() ?? null,
        },
      ]),
    );
  }

  async forSeller(sellerId: string): Promise<SellerListingDto[]> {
    const rows = await this.views(eq(listings.sellerId, sellerId), [desc(listings.createdAt)]);
    if (!rows.length) return [];
    const assets = await this.db
      .select()
      .from(ticketAssets)
      .where(
        inArray(
          ticketAssets.listingId,
          rows.map((r) => r.listing.id),
        ),
      )
      .orderBy(asc(ticketAssets.position));
    const sales = await this.sales(rows.map((r) => r.listing.id));
    return rows.map((r) =>
      this.toSeller(
        r,
        assets.filter((a) => a.listingId === r.listing.id),
        sales.get(r.listing.id) ?? null,
      ),
    );
  }

  private toSeller(
    view: ListingView,
    assets: TicketAssetRow[],
    sale: ListingSaleDto | null,
  ): SellerListingDto {
    return {
      ...toPublicListing(view),
      reservePriceKobo: view.listing.reservePriceKobo,
      tickets: assets.map(toTicketAsset),
      sale,
      createdAt: view.listing.createdAt.toISOString(),
    };
  }
}
