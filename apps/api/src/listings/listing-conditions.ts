import { and, eq, gt, or, sql } from 'drizzle-orm';
import { events, listings } from '../db/schema/index.js';

/**
 * Listings buyers can act on: active, and (for auctions) not past their end time.
 * Event start is checked where events are joined (see `upcomingEvent`).
 * The auctions job closes ended auctions within a minute; this hides them in the meantime.
 */
export const liveListing = () =>
  and(
    eq(listings.status, 'active'),
    or(eq(listings.type, 'fixed'), gt(listings.auctionEndsAt, sql`now()`)),
  );

export const upcomingEvent = () => gt(events.startsAt, sql`now()`);
