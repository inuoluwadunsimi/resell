import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type {
  AdminDisputeDto,
  AdminDisputeListItemDto,
  DisputeDto,
  DisputeParty,
  DisputeStatus,
} from '@resell/shared';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  disputeMessages,
  disputes,
  events,
  listings,
  orders,
  ticketAssets,
  users,
  type DisputeRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { toEventDto } from '../events/events.service.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

@Injectable()
export class DisputesQueries {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async view(dispute: DisputeRow, party: DisputeParty, viewerId: string): Promise<DisputeDto> {
    const messages = await this.db
      .select()
      .from(disputeMessages)
      .where(eq(disputeMessages.disputeId, dispute.id))
      .orderBy(asc(disputeMessages.createdAt), asc(disputeMessages.id));
    return {
      id: dispute.id,
      orderId: dispute.orderId,
      status: dispute.status,
      reason: dispute.reason,
      outcome: dispute.outcome,
      resolutionNote: dispute.resolutionNote,
      viewerParty: party,
      messages: messages.map((m) => ({
        id: m.id,
        party: m.party,
        mine: m.authorId === viewerId,
        body: m.body,
        attachment: m.attachmentKey
          ? {
              name: m.attachmentName ?? 'attachment',
              contentType: m.attachmentContentType ?? 'application/octet-stream',
              sizeBytes: m.attachmentSizeBytes ?? 0,
            }
          : null,
        createdAt: m.createdAt.toISOString(),
      })),
      createdAt: dispute.createdAt.toISOString(),
      resolvedAt: iso(dispute.resolvedAt),
    };
  }

  /** Disputes the user lost as a seller, by user. */
  async strikes(userIds: string[]): Promise<Map<string, number>> {
    if (!userIds.length) return new Map();
    const rows = await this.db
      .select({ sellerId: disputes.sellerId, n: count() })
      .from(disputes)
      .where(and(inArray(disputes.sellerId, userIds), eq(disputes.outcome, 'refund_buyer')))
      .groupBy(disputes.sellerId);
    return new Map(rows.map((r) => [r.sellerId, r.n]));
  }

  async adminList(status: DisputeStatus | undefined): Promise<AdminDisputeListItemDto[]> {
    const buyer = sql<
      string | null
    >`(select display_name from ${users} where id = ${disputes.buyerId})`;
    const seller = sql<
      string | null
    >`(select display_name from ${users} where id = ${disputes.sellerId})`;
    const rows = await this.db
      .select({
        dispute: disputes,
        eventName: events.name,
        totalKobo: orders.totalKobo,
        buyerName: buyer,
        sellerName: seller,
        messageCount:
          sql<number>`(select count(*) from ${disputeMessages} m where m.dispute_id = ${disputes.id})`.mapWith(
            Number,
          ),
      })
      .from(disputes)
      .innerJoin(orders, eq(orders.id, disputes.orderId))
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(status ? eq(disputes.status, status) : undefined)
      // Oldest open first: they have waited longest.
      .orderBy(status === 'open' ? asc(disputes.createdAt) : desc(disputes.createdAt))
      .limit(200);
    const strikes = await this.strikes([
      ...new Set(rows.flatMap((r) => [r.dispute.buyerId, r.dispute.sellerId])),
    ]);
    return rows.map((r) => ({
      id: r.dispute.id,
      orderId: r.dispute.orderId,
      status: r.dispute.status,
      reason: r.dispute.reason,
      outcome: r.dispute.outcome,
      eventName: r.eventName,
      totalKobo: r.totalKobo,
      buyer: {
        id: r.dispute.buyerId,
        displayName: r.buyerName,
        strikes: strikes.get(r.dispute.buyerId) ?? 0,
      },
      seller: {
        id: r.dispute.sellerId,
        displayName: r.sellerName,
        strikes: strikes.get(r.dispute.sellerId) ?? 0,
      },
      messageCount: r.messageCount,
      createdAt: r.dispute.createdAt.toISOString(),
    }));
  }

  async adminDetail(disputeId: string, adminId: string): Promise<AdminDisputeDto> {
    const [row] = await this.db
      .select({ dispute: disputes, order: orders, listing: listings, event: events })
      .from(disputes)
      .innerJoin(orders, eq(orders.id, disputes.orderId))
      .innerJoin(listings, eq(listings.id, orders.listingId))
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(disputes.id, disputeId));
    if (!row) throw new NotFoundException('Dispute not found');
    const { dispute, order, listing } = row;
    const people = await this.db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, [dispute.buyerId, dispute.sellerId]));
    const strikes = await this.strikes([dispute.buyerId, dispute.sellerId]);
    const person = (id: string) => ({
      id,
      displayName: people.find((p) => p.id === id)?.displayName ?? null,
      strikes: strikes.get(id) ?? 0,
    });
    const tickets = await this.db
      .select({
        id: ticketAssets.id,
        position: ticketAssets.position,
        barcodeDetected: ticketAssets.barcodeDetected,
      })
      .from(ticketAssets)
      .where(eq(ticketAssets.listingId, listing.id))
      .orderBy(asc(ticketAssets.position));
    return {
      ...(await this.view(dispute, 'admin', adminId)),
      order: {
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        totalKobo: order.totalKobo,
        priceKobo: order.priceKobo,
        ticketCount: listing.ticketCount,
        ticketType: listing.ticketType,
        paidAt: iso(order.paidAt),
        releaseAt: iso(order.releaseAt),
        ticketsFirstViewedAt: iso(order.ticketsFirstViewedAt),
        event: toEventDto(row.event),
      },
      buyer: person(dispute.buyerId),
      seller: person(dispute.sellerId),
      tickets,
    };
  }
}
