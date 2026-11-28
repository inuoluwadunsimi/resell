import { LISTING_STATUSES, LISTING_TYPES } from '@resell/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { timestamptz } from './columns.js';
import { events } from './events.js';
import { users } from './users.js';

export const listingType = pgEnum('listing_type', LISTING_TYPES);
export const listingStatus = pgEnum('listing_status', LISTING_STATUSES);

/** Kobo amounts: bigint, read as JS numbers (safe up to ~₦90 trillion). */
const kobo = () => bigint({ mode: 'number' });

export const listings = pgTable(
  'listings',
  {
    id: uuid().primaryKey().defaultRandom(),
    sellerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    eventId: uuid()
      .notNull()
      .references(() => events.id, { onDelete: 'restrict' }),
    type: listingType().notNull(),
    status: listingStatus().notNull().default('draft'),
    ticketCount: integer().notNull(),
    ticketType: text().notNull(),
    seatInfo: text(),
    faceValueKobo: kobo(),
    description: text(),
    // Fixed price
    priceKobo: kobo(),
    // Auction
    startPriceKobo: kobo(),
    reservePriceKobo: kobo(),
    minIncrementKobo: kobo(),
    auctionEndsAt: timestamptz(),
    publishedAt: timestamptz(),
    cancelledAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('listings_event_status_idx').on(t.eventId, t.status),
    index('listings_seller_status_idx').on(t.sellerId, t.status),
    check('listings_ticket_count', sql`${t.ticketCount} between 1 and 10`),
    check(
      'listings_type_fields',
      sql`(${t.type} = 'fixed' and ${t.priceKobo} is not null)
       or (${t.type} = 'auction' and ${t.startPriceKobo} is not null and ${t.minIncrementKobo} is not null and ${t.auctionEndsAt} is not null)`,
    ),
    check(
      'listings_reserve',
      sql`${t.reservePriceKobo} is null or ${t.reservePriceKobo} >= ${t.startPriceKobo}`,
    ),
  ],
);

export type ListingRow = typeof listings.$inferSelect;

/** One private file per ticket. */
export const ticketAssets = pgTable(
  'ticket_assets',
  {
    id: uuid().primaryKey(),
    listingId: uuid()
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    storageKey: text().notNull(),
    contentType: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    barcodeDetected: boolean().notNull(),
    barcodeFormats: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [index('ticket_assets_listing_idx').on(t.listingId)],
);

export type TicketAssetRow = typeof ticketAssets.$inferSelect;

export const fingerprintKind = pgEnum('fingerprint_kind', ['barcode', 'file']);

/**
 * Hashes identifying a physical ticket: each decoded barcode payload, and the file bytes.
 * A ticket whose fingerprint is on another live listing can't be listed again.
 */
export const ticketFingerprints = pgTable(
  'ticket_fingerprints',
  {
    assetId: uuid()
      .notNull()
      .references(() => ticketAssets.id, { onDelete: 'cascade' }),
    listingId: uuid()
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    kind: fingerprintKind().notNull(),
    hash: text().notNull(),
  },
  (t) => [
    index('ticket_fingerprints_hash_idx').on(t.hash),
    index('ticket_fingerprints_listing_idx').on(t.listingId),
  ],
);
