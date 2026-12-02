import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { OrderDto } from '@resell/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  disputes,
  events,
  listings,
  orders,
  payments,
  ratings,
  ticketAssets,
  type DisputeRow,
  type EventRow,
  type ListingRow,
  type OrderRow,
  type RatingRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { toEventDto } from '../events/events.service.js';
import { isPaid } from './orders.service.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

const columns = {
  order: orders,
  listing: listings,
  event: events,
  dispute: disputes,
  rating: ratings,
};

interface OrderView {
  order: OrderRow;
  listing: ListingRow;
  event: EventRow;
  dispute: DisputeRow | null;
  rating: RatingRow | null;
}

/** A buyer may dispute a paid order until its escrow is released, once. */
export const canDispute = (o: OrderRow, dispute: unknown, now = new Date()) =>
  o.status === 'paid' && !dispute && !!o.releaseAt && o.releaseAt > now;

/** A buyer may rate the seller once the event has started, once per order. */
export const canRate = (o: OrderRow, event: EventRow, rating: unknown, now = new Date()) =>
  ['paid', 'completed', 'refunded'].includes(o.status) && !rating && event.startsAt <= now;

@Injectable()
export class OrdersQueries {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** An order as its buyer or seller sees it. */
  async forParticipant(userId: string, orderId: string): Promise<OrderDto> {
    const [row] = await this.db
      .select(columns)
      .from(orders)
      .innerJoin(listings, eq(listings.id, orders.listingId))
      .innerJoin(events, eq(events.id, orders.eventId))
      .leftJoin(disputes, eq(disputes.orderId, orders.id))
      .leftJoin(ratings, eq(ratings.orderId, orders.id))
      .where(eq(orders.id, orderId));
    if (!row || (row.order.buyerId !== userId && row.order.sellerId !== userId)) {
      throw new NotFoundException('Order not found');
    }
    const role = row.order.buyerId === userId ? 'buyer' : 'seller';
    const tickets =
      role === 'buyer' && isPaid(row.order)
        ? await this.db
            .select({
              id: ticketAssets.id,
              position: ticketAssets.position,
              contentType: ticketAssets.contentType,
            })
            .from(ticketAssets)
            .where(eq(ticketAssets.listingId, row.order.listingId))
            .orderBy(asc(ticketAssets.position))
        : [];
    const [payment] =
      role === 'buyer' && row.order.status === 'awaiting_payment'
        ? await this.db
            .select()
            .from(payments)
            .where(and(eq(payments.orderId, orderId), eq(payments.status, 'pending')))
            .orderBy(desc(payments.createdAt))
            .limit(1)
        : [];
    return toOrderDto(row, role, tickets, payment ?? null);
  }

  async forBuyer(buyerId: string): Promise<OrderDto[]> {
    const rows = await this.db
      .select(columns)
      .from(orders)
      .innerJoin(listings, eq(listings.id, orders.listingId))
      .innerJoin(events, eq(events.id, orders.eventId))
      .leftJoin(disputes, eq(disputes.orderId, orders.id))
      .leftJoin(ratings, eq(ratings.orderId, orders.id))
      .where(eq(orders.buyerId, buyerId))
      .orderBy(desc(orders.createdAt))
      .limit(100);
    return rows.map((r) => toOrderDto(r, 'buyer', [], null));
  }
}

function toOrderDto(
  row: OrderView,
  role: 'buyer' | 'seller',
  tickets: OrderDto['tickets'],
  payment: { reference: string; authorizationUrl: string | null } | null,
): OrderDto {
  const { order: o, listing: l } = row;
  return {
    id: o.id,
    status: o.status,
    role,
    listingId: o.listingId,
    event: toEventDto(row.event),
    ticketCount: l.ticketCount,
    ticketType: l.ticketType,
    seatInfo: l.seatInfo,
    priceKobo: o.priceKobo,
    buyerFeeKobo: o.buyerFeeKobo,
    totalKobo: o.totalKobo,
    sellerFeeKobo: role === 'seller' ? o.sellerFeeKobo : null,
    sellerPayoutKobo: role === 'seller' ? o.sellerPayoutKobo : null,
    paymentMethod: o.paymentMethod,
    paymentReference: payment?.reference ?? null,
    checkoutUrl: payment?.authorizationUrl ?? null,
    expiresAt: iso(o.expiresAt),
    paidAt: iso(o.paidAt),
    releaseAt: iso(o.releaseAt),
    completedAt: iso(o.completedAt),
    cancelledAt: iso(o.cancelledAt),
    tickets,
    dispute: row.dispute
      ? {
          id: row.dispute.id,
          status: row.dispute.status,
          reason: row.dispute.reason,
          outcome: row.dispute.outcome,
        }
      : null,
    canDispute: role === 'buyer' && canDispute(o, row.dispute),
    rating:
      role === 'buyer' && row.rating
        ? {
            score: row.rating.score,
            comment: row.rating.comment,
            createdAt: row.rating.createdAt.toISOString(),
          }
        : null,
    canRate: role === 'buyer' && canRate(o, row.event, row.rating),
    refundedAt: iso(o.refundedAt),
    createdAt: o.createdAt.toISOString(),
  };
}
