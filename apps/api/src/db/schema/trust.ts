import {
  DISPUTE_OUTCOMES,
  DISPUTE_PARTIES,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
} from '@resell/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { timestamptz } from './columns.js';
import { orders } from './orders.js';
import { users } from './users.js';

export const disputeReason = pgEnum('dispute_reason', DISPUTE_REASONS);
export const disputeStatus = pgEnum('dispute_status', DISPUTE_STATUSES);
export const disputeOutcome = pgEnum('dispute_outcome', DISPUTE_OUTCOMES);
export const disputeParty = pgEnum('dispute_party', DISPUTE_PARTIES);

/** A buyer's complaint about a paid order. While open, the order's escrow is not released. */
export const disputes = pgTable(
  'disputes',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** One dispute per order, ever: a decided dispute can't be reopened. */
    orderId: uuid()
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'restrict' }),
    buyerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: disputeReason().notNull(),
    status: disputeStatus().notNull().default('open'),
    outcome: disputeOutcome(),
    resolutionNote: text(),
    resolvedById: uuid().references(() => users.id, { onDelete: 'restrict' }),
    resolvedAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('disputes_open_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'open'`),
    index('disputes_seller_idx').on(t.sellerId, t.outcome),
    check(
      'disputes_resolution',
      sql`(${t.status} = 'open') = (${t.outcome} is null and ${t.resolvedAt} is null)`,
    ),
  ],
);

export type DisputeRow = typeof disputes.$inferSelect;

/** The conversation on a dispute. Append-only. */
export const disputeMessages = pgTable(
  'dispute_messages',
  {
    id: uuid().primaryKey().defaultRandom(),
    disputeId: uuid()
      .notNull()
      .references(() => disputes.id, { onDelete: 'restrict' }),
    authorId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    party: disputeParty().notNull(),
    body: text().notNull(),
    attachmentKey: text(),
    attachmentName: text(),
    attachmentContentType: text(),
    attachmentSizeBytes: integer(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [index('dispute_messages_dispute_idx').on(t.disputeId, t.createdAt)],
);

export type DisputeMessageRow = typeof disputeMessages.$inferSelect;

/** A buyer's rating of the seller, once per order. */
export const ratings = pgTable(
  'ratings',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    raterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    score: smallint().notNull(),
    comment: text(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('ratings_order_uq').on(t.orderId),
    index('ratings_seller_idx').on(t.sellerId, t.createdAt),
    check('ratings_score_range', sql`${t.score} between 1 and 5`),
  ],
);

export type RatingRow = typeof ratings.$inferSelect;
