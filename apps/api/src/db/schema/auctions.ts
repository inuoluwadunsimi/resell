import { BID_FUNDING_STATUSES, BID_STATUSES, PAYMENT_METHODS } from '@resell/shared';
import { sql } from 'drizzle-orm';
import { bigserial, check, index, pgEnum, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { kobo, timestamptz } from './columns.js';
import { listings } from './listings.js';
import { orders } from './orders.js';
import { payments, refunds } from './payments.js';
import { users } from './users.js';

export const bidStatus = pgEnum('bid_status', BID_STATUSES);
export const bidFundingStatus = pgEnum('bid_funding_status', BID_FUNDING_STATUSES);
export const fundingSource = pgEnum('funding_source', PAYMENT_METHODS);

/**
 * A bidder's position in one auction. Raising updates the row; `bid_history` keeps each step.
 * Invariant while active: heldKobo = sum of held fundings = amount + the buyer fee at the time.
 */
export const bids = pgTable(
  'bids',
  {
    id: uuid().primaryKey().defaultRandom(),
    listingId: uuid()
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    bidderId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: bidStatus().notNull().default('active'),
    amountKobo: kobo().notNull().default(0),
    heldKobo: kobo().notNull().default(0),
    /** When the bid reached its current amount; earlier wins a tie. */
    amountSetAt: timestamptz().notNull().defaultNow(),
    orderId: uuid().references(() => orders.id, { onDelete: 'restrict' }),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex('bids_listing_bidder_uq').on(t.listingId, t.bidderId),
    index('bids_bidder_idx').on(t.bidderId, t.updatedAt),
    index('bids_listing_amount_idx')
      .on(t.listingId, t.amountKobo)
      .where(sql`${t.status} = 'active'`),
    check('bids_held_non_negative', sql`${t.heldKobo} >= 0 and ${t.amountKobo} >= 0`),
  ],
);

export type BidRow = typeof bids.$inferSelect;

/** Money behind a bid: a wallet debit or a Paystack payment. */
export const bidFundings = pgTable(
  'bid_fundings',
  {
    id: uuid().primaryKey().defaultRandom(),
    bidId: uuid()
      .notNull()
      .references(() => bids.id, { onDelete: 'restrict' }),
    source: fundingSource().notNull(),
    status: bidFundingStatus().notNull(),
    amountKobo: kobo().notNull(),
    /** The bid amount this funding raises the bid to. */
    bidKobo: kobo().notNull(),
    /** The bid's held money when this was created; a Paystack funding only applies if unchanged. */
    baseHeldKobo: kobo().notNull(),
    paymentId: uuid()
      .unique()
      .references(() => payments.id, { onDelete: 'restrict' }),
    refundId: uuid().references(() => refunds.id, { onDelete: 'restrict' }),
    /** Pending Paystack fundings lapse after this. */
    expiresAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('bid_fundings_bid_idx').on(t.bidId),
    index('bid_fundings_pending_idx')
      .on(t.expiresAt)
      .where(sql`${t.status} = 'pending'`),
    check('bid_fundings_amount_positive', sql`${t.amountKobo} > 0`),
    check(
      'bid_fundings_source_payment',
      sql`(${t.source} = 'paystack') = (${t.paymentId} is not null)`,
    ),
  ],
);

export type BidFundingRow = typeof bidFundings.$inferSelect;

/** Every accepted bid amount, for the public history. Append-only. */
export const bidHistory = pgTable(
  'bid_history',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    listingId: uuid()
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    bidderId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    amountKobo: kobo().notNull(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [index('bid_history_listing_idx').on(t.listingId, t.id)],
);
