import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { CreateEvent, EventDto, EventSearchQuery, EventSummaryDto } from '@resell/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  ilike,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { events, listings, type EventRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { liveListing } from '../listings/listing-conditions.js';
import { normalizeEventUrl } from './import/event-page-parser.js';

const MAX_EVENT_LEAD_DAYS = 2 * 365;

export function toEventDto(e: EventRow): EventDto {
  return {
    id: e.id,
    slug: e.slug,
    name: e.name,
    venue: e.venue,
    city: e.city,
    startsAt: e.startsAt.toISOString(),
    category: e.category,
  };
}

export function slugify(name: string, startsAt: Date): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/, '');
  const date = startsAt.toISOString().slice(0, 10);
  return `${base || 'event'}-${date}-${randomBytes(3).toString('hex')}`;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class EventsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async create(userId: string, input: CreateEvent): Promise<EventDto> {
    const startsAt = new Date(input.startsAt);
    const now = Date.now();
    if (startsAt.getTime() <= now) {
      throw new UnprocessableEntityException({
        message: 'The event must be in the future',
        errorCode: 'event_in_past',
      });
    }
    if (startsAt.getTime() > now + MAX_EVENT_LEAD_DAYS * 86_400_000) {
      throw new UnprocessableEntityException({
        message: 'The event date is too far ahead',
        errorCode: 'event_too_far',
      });
    }
    const sourceUrl = input.sourceUrl ? normalizeEventUrl(input.sourceUrl) : null;
    const [row] = await this.db
      .insert(events)
      .values({
        ...input,
        sourceUrl,
        startsAt,
        slug: slugify(input.name, startsAt),
        createdById: userId,
      })
      .onConflictDoNothing()
      .returning();
    if (row) return toEventDto(row);
    // Someone already created the event for this link: reuse it instead of duplicating.
    const [existing] = await this.db.select().from(events).where(eq(events.sourceUrl, sourceUrl!));
    return toEventDto(existing!);
  }

  async getRow(id: string): Promise<EventRow | undefined> {
    const [row] = await this.db.select().from(events).where(eq(events.id, id));
    return row;
  }

  async getBySlug(slug: string): Promise<EventRow> {
    const [row] = await this.db.select().from(events).where(eq(events.slug, slug));
    if (!row) throw new NotFoundException('Event not found');
    return row;
  }

  /**
   * Upcoming events, with live listing counts and the lowest asking price.
   * `withListingsOnly` for browsing; off for the seller's event picker.
   */
  async search(
    query: EventSearchQuery,
    { withListingsOnly }: { withListingsOnly: boolean },
  ): Promise<{ items: EventSummaryDto[]; nextOffset: number | null }> {
    const stats = this.db
      .select({
        eventId: listings.eventId,
        n: count().as('n'),
        minPrice: sql<
          string | null
        >`min(coalesce(${listings.priceKobo}, ${listings.startPriceKobo}))`.as('min_price'),
      })
      .from(listings)
      .where(liveListing())
      .groupBy(listings.eventId)
      .as('stats');

    const filters: (SQL | undefined)[] = [gt(events.startsAt, sql`now()`)];
    if (withListingsOnly) filters.push(gt(stats.n, 0));
    if (query.city) filters.push(sql`lower(${events.city}) = lower(${query.city})`);
    if (query.category) filters.push(eq(events.category, query.category));
    const q = query.q?.trim();
    if (q) {
      const like = `%${escapeLike(q)}%`;
      filters.push(
        or(ilike(events.name, like), ilike(events.venue, like), sql`${events.name} % ${q}`),
      );
    }

    const rows = await this.db
      .select({ ...getTableColumns(events), listingCount: stats.n, minPrice: stats.minPrice })
      .from(events)
      .leftJoin(stats, eq(stats.eventId, events.id))
      .where(and(...filters))
      .orderBy(
        ...(q ? [desc(sql`similarity(${events.name}, ${q})`)] : []),
        asc(events.startsAt),
        asc(events.id),
      )
      .limit(query.limit + 1)
      .offset(query.offset);

    const items = rows.slice(0, query.limit).map(({ listingCount, minPrice, ...event }) => ({
      ...toEventDto(event),
      activeListingCount: Number(listingCount ?? 0),
      minPriceKobo: minPrice === null || minPrice === undefined ? null : Number(minPrice),
    }));
    return { items, nextOffset: rows.length > query.limit ? query.offset + query.limit : null };
  }
}
