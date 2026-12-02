import {
  ORDER_PAYMENT_METHODS,
  ORDER_STATUSES,
  PAYOUT_REASONS,
  PAYOUT_STATUSES,
} from '@resell/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { bankAccounts } from './bank-accounts.js';
import { kobo, timestamptz } from './columns.js';
import { events } from './events.js';
import { listings } from './listings.js';
import { users } from './users.js';

export const orderStatus = pgEnum('order_status', ORDER_STATUSES);
export const paymentMethod = pgEnum('payment_method', ORDER_PAYMENT_METHODS);

/** A buyer's purchase of a whole listing. Amounts are fixed when the order is placed. */
export const orders = pgTable(
  'orders',
  {
    id: uuid().primaryKey().defaultRandom(),
    listingId: uuid()
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),
    buyerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: orderStatus().notNull(),
    paymentMethod: paymentMethod().notNull(),
    priceKobo: kobo().notNull(),
    buyerFeeKobo: kobo().notNull(),
    sellerFeeKobo: kobo().notNull(),
    totalKobo: kobo().notNull(),
    sellerPayoutKobo: kobo().notNull(),
    expiresAt: timestamptz(),
    paidAt: timestamptz(),
    releaseAt: timestamptz(),
    completedAt: timestamptz(),
    cancelledAt: timestamptz(),
    cancelReason: text(),
    /** A dispute was decided for the buyer. */
    refundedAt: timestamptz(),
    ticketsFirstViewedAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // One live order per listing: the database refuses a second buyer.
    uniqueIndex('orders_listing_live_uq')
      .on(t.listingId)
      .where(sql`${t.status} in ('awaiting_payment', 'paid', 'completed')`),
    index('orders_buyer_idx').on(t.buyerId, t.createdAt),
    index('orders_seller_idx').on(t.sellerId, t.createdAt),
    index('orders_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'awaiting_payment'`),
    index('orders_release_idx')
      .on(t.releaseAt)
      .where(sql`${t.status} = 'paid'`),
    check(
      'orders_amounts',
      sql`${t.totalKobo} = ${t.priceKobo} + ${t.buyerFeeKobo} and ${t.sellerPayoutKobo} = ${t.priceKobo} - ${t.sellerFeeKobo}`,
    ),
  ],
);

export type OrderRow = typeof orders.$inferSelect;

export const payoutStatus = pgEnum('payout_status', PAYOUT_STATUSES);
export const payoutReason = pgEnum('payout_reason', PAYOUT_REASONS);

/** Money out through Paystack Transfers. The wallet is debited when the row is created. */
export const payouts = pgTable(
  'payouts',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Ours, sent to Paystack: `po_` + 20 base36 characters. */
    reference: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    bankAccountId: uuid()
      .notNull()
      .references(() => bankAccounts.id, { onDelete: 'restrict' }),
    reason: payoutReason().notNull(),
    orderId: uuid().references(() => orders.id, { onDelete: 'restrict' }),
    status: payoutStatus().notNull().default('pending'),
    amountKobo: kobo().notNull(),
    feeKobo: kobo(),
    paystackTransferCode: text(),
    attempts: integer().notNull().default(0),
    failureReason: text(),
    completedAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('payouts_user_idx').on(t.userId, t.createdAt),
    index('payouts_open_idx')
      .on(t.updatedAt)
      .where(sql`${t.status} in ('pending', 'processing')`),
    uniqueIndex('payouts_order_uq').on(t.orderId),
    check('payouts_amount_positive', sql`${t.amountKobo} > 0`),
  ],
);

export type PayoutRow = typeof payouts.$inferSelect;
