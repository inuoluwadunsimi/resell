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
  ORDER_PAYMENT_WINDOW_MINUTES,
  RELEASE_HOURS_AFTER_EVENT,
  computeFees,
  type CheckoutDto,
  type PaymentMethod,
} from '@resell/shared';
import { and, asc, eq, lt, notExists, sql } from 'drizzle-orm';
import { AppConfig } from '../config/config.service.js';
import {
  disputes,
  events,
  listings,
  orders,
  payments,
  ticketAssets,
  users,
  type EventRow,
  type ListingRow,
  type OrderRow,
  type PaymentRow,
  type UserRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import {
  InsufficientFundsError,
  LedgerService,
  constraintOf,
  type Tx,
} from '../ledger/ledger.service.js';
import { PaymentsService, receivedLines, type AfterCommit } from '../payments/payments.service.js';
import { PayoutsService } from '../payments/payouts.service.js';
import { RefundsService } from '../payments/refunds.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { messages } from '../notifications/messages.js';
import { shareBankAccount } from '../banking/linked-accounts.js';

const unprocessable = (errorCode: string, message: string) =>
  new UnprocessableEntityException({ message, errorCode });

export interface PlacedOrder {
  orderId: string;
  /** Present when the buyer must finish paying on Paystack. */
  checkout: CheckoutDto | null;
}

/**
 * Fixed-price purchases. A listing is bought whole. Paying from the wallet completes at once;
 * paying on Paystack reserves the listing for ORDER_PAYMENT_WINDOW_MINUTES. Either way the
 * buyer's money sits in escrow until RELEASE_HOURS_AFTER_EVENT after the event starts.
 */
@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
    private readonly refunds: RefundsService,
    private readonly notifications: NotificationsService,
    private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.payments.registerHandler('order', {
      onPaymentSucceeded: (tx, payment, fee) => this.onPaymentSucceeded(tx, payment, fee),
    });
  }

  async place(buyer: UserRow, listingId: string, method: PaymentMethod): Promise<PlacedOrder> {
    const placed = await this.db
      .transaction(async (tx) => {
        const { listing, event } = await this.lockListing(tx, listingId);

        if (listing.sellerId === buyer.id) {
          throw unprocessable('own_listing', "You can't buy your own listing");
        }
        if (await shareBankAccount(tx, buyer.id, listing.sellerId)) {
          throw unprocessable(
            'linked_account',
            "You can't buy this listing: your account is linked to the seller's",
          );
        }
        if (listing.status === 'reserved') {
          const [mine] = await tx
            .select()
            .from(orders)
            .where(
              and(
                eq(orders.listingId, listingId),
                eq(orders.buyerId, buyer.id),
                eq(orders.status, 'awaiting_payment'),
              ),
            );
          // The same buyer coming back: carry on with their order.
          // A declined card leaves the order open; a fresh payment lets them try again.
          if (mine) {
            const payment =
              (await this.openPayment(tx, mine.id)) ??
              (await this.payments.createPayment(tx, {
                userId: buyer.id,
                purpose: 'order',
                amountKobo: mine.totalKobo,
                orderId: mine.id,
              }));
            return { order: mine, payment };
          }
          throw new ConflictException({
            message: 'Someone is paying for this listing right now. Check back in a few minutes.',
            errorCode: 'listing_reserved',
          });
        }
        if (listing.status !== 'active') {
          throw new ConflictException({
            message: 'This listing is no longer available',
            errorCode: 'listing_unavailable',
          });
        }
        if (listing.type !== 'fixed' || listing.priceKobo === null) {
          throw unprocessable('listing_not_buyable', 'Auction listings are bought by bidding');
        }
        if (event.startsAt.getTime() <= Date.now()) {
          throw unprocessable('event_started', 'This event has already started');
        }

        const fees = computeFees(listing.priceKobo, {
          sellerBps: this.config.get('FEE_SELLER_BPS'),
          buyerBps: this.config.get('FEE_BUYER_BPS'),
        });
        const now = new Date();
        const base = {
          listingId,
          eventId: event.id,
          buyerId: buyer.id,
          sellerId: listing.sellerId,
          paymentMethod: method,
          priceKobo: fees.price,
          buyerFeeKobo: fees.buyerFee,
          sellerFeeKobo: fees.sellerFee,
          totalKobo: fees.buyerTotal,
          sellerPayoutKobo: fees.sellerPayout,
        };

        if (method === 'wallet') {
          const [order] = await tx
            .insert(orders)
            .values({ ...base, status: 'paid', paidAt: now, releaseAt: releaseAt(event) })
            .returning();
          try {
            await this.ledger.post(tx, {
              kind: 'order_payment',
              idempotencyKey: `order-wallet:${order!.id}`,
              description: `Tickets: ${event.name}`,
              lines: [
                { account: { wallet: buyer.id }, amountKobo: order!.totalKobo },
                { account: { system: 'escrow' }, amountKobo: -order!.totalKobo },
              ],
            });
          } catch (error) {
            if (error instanceof InsufficientFundsError) {
              throw unprocessable(
                'insufficient_wallet_balance',
                'Your wallet balance is too low. Top up or pay by card or transfer.',
              );
            }
            throw error;
          }
          await tx.update(listings).set({ status: 'sold' }).where(eq(listings.id, listingId));
          await this.notifyPaid(tx, order!, event.name);
          return { order: order!, payment: null };
        }

        const [order] = await tx
          .insert(orders)
          .values({
            ...base,
            status: 'awaiting_payment',
            expiresAt: new Date(now.getTime() + ORDER_PAYMENT_WINDOW_MINUTES * 60_000),
          })
          .returning();
        await tx.update(listings).set({ status: 'reserved' }).where(eq(listings.id, listingId));
        const payment = await this.payments.createPayment(tx, {
          userId: buyer.id,
          purpose: 'order',
          amountKobo: order!.totalKobo,
          orderId: order!.id,
        });
        return { order: order!, payment };
      })
      .catch((error: unknown) => {
        if (constraintOf(error) === 'orders_listing_live_uq') {
          throw new ConflictException({
            message: 'This listing is no longer available',
            errorCode: 'listing_unavailable',
          });
        }
        throw error;
      });

    if (!placed.payment) return { orderId: placed.order.id, checkout: null };
    if (placed.payment.authorizationUrl) {
      return {
        orderId: placed.order.id,
        checkout: {
          reference: placed.payment.reference,
          authorizationUrl: placed.payment.authorizationUrl,
        },
      };
    }
    try {
      return {
        orderId: placed.order.id,
        checkout: await this.payments.startCheckout(buyer, placed.payment),
      };
    } catch (error) {
      // Paystack unavailable: give the listing back rather than holding it for 20 minutes.
      await this.cancelAwaiting(placed.order.id, 'checkout_failed');
      throw error;
    }
  }

  /** The buyer gives up before paying. */
  async cancelByBuyer(buyerId: string, orderId: string): Promise<void> {
    const [order] = await this.db.select().from(orders).where(eq(orders.id, orderId));
    if (!order || order.buyerId !== buyerId) throw new NotFoundException('Order not found');
    if (order.status !== 'awaiting_payment') {
      throw unprocessable('order_not_cancellable', 'Only unpaid orders can be cancelled');
    }
    await this.cancelAwaiting(orderId, 'buyer_cancelled');
  }

  /**
   * A Paystack payment for an order succeeded. Normally that pays the order. If the order
   * was cancelled meanwhile, it's revived when the listing is still free; otherwise the
   * payment is refunded to the buyer's card or account. Money received is never dropped.
   */
  private async onPaymentSucceeded(
    tx: Tx,
    payment: PaymentRow,
    feeKobo: number,
  ): Promise<void | AfterCommit> {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, payment.orderId!))
      .for('update');
    if (!order) throw new Error(`Payment ${payment.reference} has no order`);
    const { listing, event } = await this.lockListing(tx, order.listingId);

    const revivable =
      order.status === 'cancelled' &&
      listing.status === 'active' &&
      event.startsAt.getTime() > Date.now();
    if (order.status === 'awaiting_payment' || revivable) {
      await this.ledger.post(tx, {
        kind: 'order_payment',
        idempotencyKey: `payment:${payment.reference}`,
        description: `Tickets: ${event.name}`,
        lines: receivedLines(payment, feeKobo, { system: 'escrow' }),
      });
      await tx
        .update(orders)
        .set({
          status: 'paid',
          paidAt: new Date(),
          releaseAt: releaseAt(event),
          cancelledAt: null,
          cancelReason: null,
        })
        .where(eq(orders.id, order.id));
      await tx.update(listings).set({ status: 'sold' }).where(eq(listings.id, listing.id));
      await this.notifyPaid(tx, order, event.name);
      return;
    }

    this.logger.warn(
      `Payment ${payment.reference} arrived for ${order.status} order ${order.id}; refunding it`,
    );
    const reason = `${event.name} was no longer available when your payment arrived`;
    await this.ledger.post(tx, {
      kind: 'refund',
      idempotencyKey: `payment:${payment.reference}`,
      description: `Refund: ${reason}`,
      lines: receivedLines(payment, feeKobo, { system: 'refunds_in_transit' }),
    });
    const refund = await this.refunds.create(tx, { payment, reason });
    return () => this.refunds.dispatch(refund.id);
  }

  /**
   * Unpaid orders past their window. Each payment is checked with Paystack first, so a buyer
   * whose transfer just landed keeps the order.
   */
  async expireUnpaid(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.status, 'awaiting_payment'), lt(orders.expiresAt, now)))
      .orderBy(asc(orders.expiresAt))
      .limit(200);
    let expired = 0;
    for (const { id } of due) {
      try {
        const pending = await this.db
          .select({ reference: payments.reference })
          .from(payments)
          .where(and(eq(payments.orderId, id), eq(payments.status, 'pending')));
        for (const p of pending) await this.payments.refresh(p.reference);
        if (await this.cancelAwaiting(id, 'payment_timeout')) expired++;
      } catch (error) {
        this.logger.warn(`Expiring order ${id} failed: ${String(error)}`);
      }
    }
    return expired;
  }

  /**
   * Paid orders whose release time has passed: escrow goes to the platform (fees) and the
   * seller's wallet, then out to the seller's bank account.
   */
  async releaseDue(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.sellerId))
      .where(
        and(
          eq(orders.status, 'paid'),
          lt(orders.releaseAt, now),
          // Suspended sellers aren't paid until an admin reinstates them or refunds the buyer.
          eq(users.status, 'active'),
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(disputes)
              .where(and(eq(disputes.orderId, orders.id), eq(disputes.status, 'open'))),
          ),
        ),
      )
      .orderBy(asc(orders.releaseAt))
      .limit(200);
    let released = 0;
    for (const { id } of due) {
      try {
        const payoutId = await this.db.transaction(async (tx) => {
          const [order] = await tx
            .select({ order: orders, eventName: events.name })
            .from(orders)
            .innerJoin(events, eq(events.id, orders.eventId))
            .where(eq(orders.id, id))
            .for('update', { of: orders });
          if (!order || order.order.status !== 'paid') return undefined;
          const o = order.order;
          // A dispute opened since the query above (it locks the order too).
          const [dispute] = await tx
            .select({ id: disputes.id })
            .from(disputes)
            .where(and(eq(disputes.orderId, o.id), eq(disputes.status, 'open')));
          if (dispute) return undefined;
          await this.ledger.post(tx, {
            kind: 'order_release',
            idempotencyKey: `release:${o.id}`,
            description: `Sale: ${order.eventName}`,
            lines: [
              { account: { system: 'escrow' }, amountKobo: o.totalKobo },
              {
                account: { system: 'platform_fees' },
                amountKobo: -(o.buyerFeeKobo + o.sellerFeeKobo),
              },
              { account: { wallet: o.sellerId }, amountKobo: -o.sellerPayoutKobo },
            ],
          });
          await tx
            .update(orders)
            .set({ status: 'completed', completedAt: new Date() })
            .where(eq(orders.id, o.id));
          const payout = await this.payouts.create(tx, {
            userId: o.sellerId,
            amountKobo: o.sellerPayoutKobo,
            reason: 'sale',
            orderId: o.id,
          });
          await this.notifications.queue(
            tx,
            o.sellerId,
            messages.saleReleased({
              orderId: o.id,
              eventName: order.eventName,
              payoutKobo: o.sellerPayoutKobo,
              toBank: !!payout,
            }),
          );
          if (!payout) {
            this.logger.warn(
              `Seller of order ${o.id} has no bank account; earnings stay in wallet`,
            );
          }
          return payout?.id ?? null;
        });
        if (payoutId === undefined) continue;
        released++;
        if (payoutId) await this.payouts.dispatch(payoutId);
      } catch (error) {
        this.logger.error(
          `Releasing order ${id} failed`,
          error instanceof Error ? error.stack : error,
        );
      }
    }
    return released;
  }

  private async notifyPaid(tx: Tx, order: OrderRow, eventName: string): Promise<void> {
    await this.notifications.queue(
      tx,
      order.buyerId,
      messages.orderPaidBuyer({ orderId: order.id, eventName, totalKobo: order.totalKobo }),
    );
    await this.notifications.queue(
      tx,
      order.sellerId,
      messages.orderPaidSeller({
        orderId: order.id,
        eventName,
        payoutKobo: order.sellerPayoutKobo,
      }),
    );
  }

  /** Cancels an unpaid order and frees its listing. False if it was no longer unpaid. */
  private cancelAwaiting(orderId: string, reason: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [order] = await tx
        .update(orders)
        .set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: reason })
        .where(and(eq(orders.id, orderId), eq(orders.status, 'awaiting_payment')))
        .returning();
      if (!order) return false;
      await tx
        .update(listings)
        .set({ status: 'active' })
        .where(and(eq(listings.id, order.listingId), eq(listings.status, 'reserved')));
      return true;
    });
  }

  private async openPayment(tx: Tx, orderId: string): Promise<PaymentRow | null> {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'pending')))
      .orderBy(sql`${payments.createdAt} desc`)
      .limit(1);
    return payment ?? null;
  }

  private async lockListing(
    tx: Tx,
    listingId: string,
  ): Promise<{ listing: ListingRow; event: EventRow }> {
    const [row] = await tx
      .select({ listing: listings, event: events })
      .from(listings)
      .innerJoin(events, eq(events.id, listings.eventId))
      .where(eq(listings.id, listingId))
      .for('update', { of: listings });
    if (!row) throw new NotFoundException('Listing not found');
    return row;
  }

  /** Storage key of a ticket file the buyer may download, recording the first view. */
  async ticketFileForBuyer(
    buyerId: string,
    orderId: string,
    assetId: string,
  ): Promise<{ key: string }> {
    const [row] = await this.db
      .select({ order: orders, key: ticketAssets.storageKey })
      .from(orders)
      .innerJoin(ticketAssets, eq(ticketAssets.listingId, orders.listingId))
      .where(and(eq(orders.id, orderId), eq(ticketAssets.id, assetId)));
    if (!row || row.order.buyerId !== buyerId || !isPaid(row.order)) {
      throw new NotFoundException('Ticket not found');
    }
    if (!row.order.ticketsFirstViewedAt) {
      await this.db
        .update(orders)
        .set({ ticketsFirstViewedAt: new Date() })
        .where(and(eq(orders.id, orderId), sql`${orders.ticketsFirstViewedAt} is null`));
    }
    return { key: row.key };
  }
}

export const isPaid = (o: OrderRow) => o.status === 'paid' || o.status === 'completed';

const releaseAt = (event: EventRow) =>
  new Date(event.startsAt.getTime() + RELEASE_HOURS_AFTER_EVENT * 3_600_000);
