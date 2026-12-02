import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { detectContentType, InjectDisk, type StorageDisk } from '@nestjs/storage';
import {
  DISPUTE_ATTACHMENT_TYPES,
  DISPUTE_REASON_LABELS,
  type DisputeParty,
  type OpenDispute,
  type ResolveDispute,
} from '@resell/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  bidFundings,
  bids,
  disputeMessages,
  disputes,
  events,
  orders,
  payments,
  refunds,
  type DisputeRow,
  type OrderRow,
  type UserRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { constraintOf, LedgerService, type Tx } from '../ledger/ledger.service.js';
import { canDispute } from '../orders/orders.queries.js';
import { RefundsService } from '../payments/refunds.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { messages } from '../notifications/messages.js';
import { TICKETS_DISK } from '../storage/storage.module.js';

const unprocessable = (errorCode: string, message: string) =>
  new UnprocessableEntityException({ message, errorCode });

export interface Attachment {
  buffer: Buffer;
  originalname: string;
}

/**
 * Buyer disputes. Opening one stops the order's escrow release; an admin then refunds the
 * buyer (to wherever the money came from) or lets the sale stand.
 */
@Injectable()
export class DisputesService {
  private readonly logger = new Logger(DisputesService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly refunds: RefundsService,
    private readonly notifications: NotificationsService,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
  ) {}

  async open(buyer: UserRow, orderId: string, input: OpenDispute): Promise<DisputeRow> {
    try {
      return await this.db.transaction(async (tx) => {
        // Locks out escrow release for this order while we decide.
        const order = await this.lockOrder(tx, orderId);
        if (!order || order.buyerId !== buyer.id) throw new NotFoundException('Order not found');
        const [existing] = await tx
          .select({ id: disputes.id })
          .from(disputes)
          .where(eq(disputes.orderId, orderId));
        if (existing) {
          throw new ConflictException({
            message: 'This order already has a dispute',
            errorCode: 'dispute_exists',
          });
        }
        if (!canDispute(order, null)) {
          throw unprocessable(
            'dispute_window_closed',
            order.status === 'paid'
              ? 'The seller has already been paid for this order'
              : 'Only paid orders can be disputed',
          );
        }
        const [dispute] = await tx
          .insert(disputes)
          .values({
            orderId,
            buyerId: buyer.id,
            sellerId: order.sellerId,
            reason: input.reason,
          })
          .returning();
        await tx.insert(disputeMessages).values({
          disputeId: dispute!.id,
          authorId: buyer.id,
          party: 'buyer',
          body: input.message,
        });
        const eventName = await this.eventName(tx, order.eventId);
        await this.notifications.queue(
          tx,
          order.sellerId,
          messages.disputeOpenedSeller({ orderId, eventName }),
        );
        await this.notifications.queue(
          tx,
          await this.notifications.admins(tx),
          messages.disputeOpenedAdmin({
            disputeId: dispute!.id,
            eventName,
            reason: DISPUTE_REASON_LABELS[input.reason],
          }),
        );
        return dispute!;
      });
    } catch (error) {
      if (constraintOf(error) === 'disputes_orderId_unique') {
        throw new ConflictException({
          message: 'This order already has a dispute',
          errorCode: 'dispute_exists',
        });
      }
      throw error;
    }
  }

  /** The viewer's side of a dispute; admins see every dispute. */
  async access(
    user: UserRow,
    orderId: string,
  ): Promise<{ dispute: DisputeRow; party: DisputeParty }> {
    const [dispute] = await this.db.select().from(disputes).where(eq(disputes.orderId, orderId));
    const party: DisputeParty | null = !dispute
      ? null
      : dispute.buyerId === user.id
        ? 'buyer'
        : dispute.sellerId === user.id
          ? 'seller'
          : user.role === 'admin'
            ? 'admin'
            : null;
    if (!dispute || !party) throw new NotFoundException('Dispute not found');
    return { dispute, party };
  }

  async postMessage(
    user: UserRow,
    orderId: string,
    body: string,
    file?: Attachment,
  ): Promise<void> {
    const { dispute, party } = await this.access(user, orderId);
    if (dispute.status !== 'open' && party !== 'admin') {
      throw unprocessable('dispute_closed', 'This dispute has been decided');
    }
    let attachment: Partial<typeof disputeMessages.$inferInsert> = {};
    if (file) {
      const contentType = detectContentType(file.buffer.subarray(0, 16));
      if (!contentType || !(DISPUTE_ATTACHMENT_TYPES as readonly string[]).includes(contentType)) {
        throw unprocessable('unsupported_file', 'Attach a photo (JPEG, PNG, WebP) or a PDF');
      }
      const key = `disputes/${dispute.id}/${randomUUID()}`;
      await this.disk.put(key, file.buffer, { contentType });
      attachment = {
        attachmentKey: key,
        attachmentName: file.originalname.slice(0, 120) || 'attachment',
        attachmentContentType: contentType,
        attachmentSizeBytes: file.buffer.length,
      };
    }
    await this.db.transaction(async (tx) => {
      const [message] = await tx
        .insert(disputeMessages)
        .values({ disputeId: dispute.id, authorId: user.id, party, body, ...attachment })
        .returning({ id: disputeMessages.id });
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
      const recipients = [dispute.buyerId, dispute.sellerId].filter((id) => id !== user.id);
      await this.notifications.queue(
        tx,
        recipients,
        messages.disputeMessage({
          orderId,
          eventName: await this.eventName(tx, order!.eventId),
          from:
            party === 'admin' ? 'Resell support' : party === 'buyer' ? 'The buyer' : 'The seller',
          messageId: message!.id,
        }),
      );
    });
  }

  private async eventName(tx: Tx | Database, eventId: string): Promise<string> {
    const [row] = await tx.select({ name: events.name }).from(events).where(eq(events.id, eventId));
    return row?.name ?? 'your event';
  }

  async attachment(
    user: UserRow,
    orderId: string,
    messageId: string,
  ): Promise<{ key: string; name: string }> {
    const { dispute } = await this.access(user, orderId);
    const [message] = await this.db
      .select()
      .from(disputeMessages)
      .where(and(eq(disputeMessages.id, messageId), eq(disputeMessages.disputeId, dispute.id)));
    if (!message?.attachmentKey) throw new NotFoundException('Attachment not found');
    return { key: message.attachmentKey, name: message.attachmentName ?? 'attachment' };
  }

  /**
   * An admin's decision. Refunding sends the buyer's whole payment (price and buyer fee) back
   * to source: Paystack payments as refunds, wallet money to the wallet. Releasing leaves the
   * order paid, so the normal escrow release pays the seller (at once if it is already due).
   */
  async resolve(admin: UserRow, disputeId: string, input: ResolveDispute): Promise<void> {
    const refundIds = await this.db.transaction(async (tx) => {
      const [found] = await tx.select().from(disputes).where(eq(disputes.id, disputeId));
      if (!found) throw new NotFoundException('Dispute not found');
      const order = await this.lockOrder(tx, found.orderId);
      const [dispute] = await tx
        .select()
        .from(disputes)
        .where(eq(disputes.id, disputeId))
        .for('update');
      if (dispute!.status !== 'open') {
        throw new ConflictException({
          message: 'This dispute has already been decided',
          errorCode: 'dispute_closed',
        });
      }
      if (order!.status !== 'paid') {
        // Can't happen while a dispute is open (release skips it), but never refund twice.
        throw new ConflictException({
          message: `The order is ${order!.status}`,
          errorCode: 'order_not_paid',
        });
      }

      const ids = input.outcome === 'refund_buyer' ? await this.refundBuyer(tx, order!) : [];
      await tx
        .update(disputes)
        .set({
          status: 'resolved',
          outcome: input.outcome,
          resolutionNote: input.note,
          resolvedById: admin.id,
          resolvedAt: new Date(),
        })
        .where(eq(disputes.id, disputeId));
      await tx.insert(disputeMessages).values({
        disputeId,
        authorId: admin.id,
        party: 'admin',
        body: input.note,
      });
      const eventName = await this.eventName(tx, order!.eventId);
      for (const party of ['buyer', 'seller'] as const) {
        await this.notifications.queue(
          tx,
          party === 'buyer' ? dispute!.buyerId : dispute!.sellerId,
          messages.disputeResolved({
            orderId: order!.id,
            eventName,
            party,
            refunded: input.outcome === 'refund_buyer',
            note: input.note,
          }),
        );
      }
      return ids;
    });
    for (const id of refundIds) await this.refunds.dispatch(id);
  }

  /** Moves the order's escrow back to the buyer. Returns refund ids to dispatch after commit. */
  private async refundBuyer(tx: Tx, order: OrderRow): Promise<string[]> {
    const [{ eventName } = { eventName: 'your order' }] = await tx
      .select({ eventName: events.name })
      .from(events)
      .where(eq(events.id, order.eventId));
    const reason = `dispute decided in your favour: ${eventName}`;

    // The Paystack payments behind this order, each refunded whole to its card or account.
    const sources =
      order.paymentMethod === 'paystack'
        ? (
            await tx
              .select({ payment: payments })
              .from(payments)
              .leftJoin(refunds, eq(refunds.paymentId, payments.id))
              .where(
                and(
                  eq(payments.orderId, order.id),
                  eq(payments.status, 'succeeded'),
                  isNull(refunds.id),
                ),
              )
              .orderBy(asc(payments.paidAt))
              .limit(1)
          ).map((r) => ({ payment: r.payment, fundingId: null as string | null }))
        : order.paymentMethod === 'auction'
          ? (
              await tx
                .select({ payment: payments, fundingId: bidFundings.id })
                .from(bidFundings)
                .innerJoin(bids, eq(bids.id, bidFundings.bidId))
                .innerJoin(payments, eq(payments.id, bidFundings.paymentId))
                .where(
                  and(
                    eq(bids.orderId, order.id),
                    eq(bidFundings.status, 'applied'),
                    eq(bidFundings.source, 'paystack'),
                  ),
                )
                .for('update', { of: bidFundings })
            ).map((r) => ({ payment: r.payment, fundingId: r.fundingId as string | null }))
          : [];

    const refundIds: string[] = [];
    let remaining = order.totalKobo;
    for (const { payment, fundingId } of sources) {
      if (payment.amountKobo > remaining) {
        this.logger.error(`Order ${order.id}: payment ${payment.reference} exceeds what's left`);
        continue;
      }
      const refund = await this.refunds.create(tx, {
        payment,
        reason,
        from: { system: 'escrow' },
      });
      if (fundingId) {
        await tx
          .update(bidFundings)
          .set({ status: 'refunded', refundId: refund.id })
          .where(eq(bidFundings.id, fundingId));
      }
      remaining -= payment.amountKobo;
      refundIds.push(refund.id);
    }

    // Wallet money (and anything a Paystack refund doesn't cover) goes to the wallet.
    if (remaining > 0) {
      await this.ledger.post(tx, {
        kind: 'order_refund',
        idempotencyKey: `order-refund:${order.id}`,
        description: `Refund: ${reason}`,
        lines: [
          { account: { system: 'escrow' }, amountKobo: remaining },
          { account: { wallet: order.buyerId }, amountKobo: -remaining },
        ],
      });
    }
    if (order.paymentMethod === 'auction') {
      await tx
        .update(bidFundings)
        .set({ status: 'released' })
        .where(
          and(
            eq(bidFundings.status, 'applied'),
            eq(bidFundings.source, 'wallet'),
            eq(
              bidFundings.bidId,
              tx.select({ id: bids.id }).from(bids).where(eq(bids.orderId, order.id)),
            ),
          ),
        );
    }
    await tx
      .update(orders)
      .set({ status: 'refunded', refundedAt: new Date() })
      .where(eq(orders.id, order.id));
    return refundIds;
  }

  private async lockOrder(tx: Tx, orderId: string): Promise<OrderRow | undefined> {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
    return order;
  }
}
