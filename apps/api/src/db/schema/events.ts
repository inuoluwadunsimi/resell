import { EVENT_CATEGORIES } from '@resell/shared';
import { sql } from 'drizzle-orm';
import { index, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { timestamptz } from './columns.js';
import { users } from './users.js';

export const eventCategory = pgEnum('event_category', EVENT_CATEGORIES);

/** Seller-created events. Duplicates are discouraged by fuzzy search at creation, merged by admins later. */
export const events = pgTable(
  'events',
  {
    id: uuid().primaryKey().defaultRandom(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    venue: text().notNull(),
    city: text().notNull(),
    startsAt: timestamptz().notNull(),
    category: eventCategory().notNull(),
    createdById: uuid().references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    index('events_starts_at_idx').on(t.startsAt),
    index('events_city_idx').on(sql`lower(${t.city})`),
    // Fuzzy name search (requires pg_trgm, enabled in the migration).
    index('events_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
);

export type EventRow = typeof events.$inferSelect;
