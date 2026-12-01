import { PAYMENT_PURPOSES, PAYMENT_STATUSES } from '@resell/shared';
import { bigint, check, index, jsonb, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { kobo, timestamptz } from './columns.js';
import { orders } from './orders.js';
import { users } from './users.js';

export const paymentPurpose = pgEnum('payment_purpose', PAYMENT_PURPOSES);
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUSES);

/** Money coming in through Paystack. The row exists before the customer is sent to pay. */
export const payments = pgTable(
  'payments',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Ours, sent to Paystack: `rs_` + 20 base36 characters. */
    reference: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    purpose: paymentPurpose().notNull(),
    orderId: uuid().references(() => orders.id, { onDelete: 'restrict' }),
    status: paymentStatus().notNull().default('pending'),
    amountKobo: kobo().notNull(),
    currency: text().notNull().default('NGN'),
    /** Paystack's charge, from the verified transaction. */
    feeKobo: kobo(),
    paystackTransactionId: bigint({ mode: 'number' }),
    channel: text(),
    authorizationUrl: text(),
    gatewayResponse: text(),
    reviewReason: text(),
    paidAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('payments_user_idx').on(t.userId, t.createdAt),
    index('payments_order_idx').on(t.orderId),
    index('payments_pending_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    check('payments_amount_positive', sql`${t.amountKobo} > 0`),
  ],
);

export type PaymentRow = typeof payments.$inferSelect;

/** Every webhook delivery we accepted, deduplicated by provider event identity. */
export const webhookEvents = pgTable('webhook_events', {
  id: uuid().primaryKey().defaultRandom(),
  provider: text().notNull(),
  /** e.g. `paystack:charge.success:<transaction id>`. */
  dedupeKey: text().notNull().unique(),
  event: text().notNull(),
  payload: jsonb().notNull(),
  receivedAt: timestamptz().notNull().defaultNow(),
  processedAt: timestamptz(),
  error: text(),
});
