import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { EventDto, ImportedEventDto } from '@resell/shared';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { events } from '../../db/schema/index.js';
import type { Database } from '../../db/types.js';
import { REDIS } from '../../redis/redis.module.js';
import { toEventDto } from '../events.service.js';
import { normalizeEventUrl, parseEventPage, type ParsedEvent } from './event-page-parser.js';
import { FetchFailedError, safeFetchHtml, UnsafeUrlError } from './safe-fetch.js';

const CACHE_TTL_SECONDS = 60 * 60;
const FIELDS = ['name', 'venue', 'city', 'startsAt', 'category'] as const;

/** Fetches a page and turns it into prefilled event details. Never creates anything itself. */
@Injectable()
export class EventImporter {
  private readonly logger = new Logger(EventImporter.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async import(url: string): Promise<ImportedEventDto> {
    const requested = normalizeEventUrl(url);
    const cacheKey = `event-import:v1:${requested}`;
    let parsed: ParsedEvent & { sourceUrl: string };

    const cached = await this.redis.get(cacheKey);
    if (cached) {
      parsed = JSON.parse(cached) as typeof parsed;
    } else {
      parsed = await this.fetchAndParse(url, requested);
      await this.redis.set(cacheKey, JSON.stringify(parsed), 'EX', CACHE_TTL_SECONDS);
    }

    const existing = await this.findExisting(parsed);
    const { canonicalUrl: _canonical, sourceUrl, ...fields } = parsed;
    return {
      sourceUrl,
      ...fields,
      existingEvent: existing,
      missing: FIELDS.filter((f) => !fields[f]),
    };
  }

  private async fetchAndParse(
    url: string,
    requested: string,
  ): Promise<ParsedEvent & { sourceUrl: string }> {
    let page;
    try {
      page = await safeFetchHtml(url);
    } catch (error) {
      if (error instanceof UnsafeUrlError) {
        throw new UnprocessableEntityException({
          message: "That link can't be used. Paste the public event page link.",
          errorCode: 'import_url_not_allowed',
        });
      }
      this.logger.warn(
        `Import fetch failed for ${requested}: ${error instanceof Error ? error.message : error}`,
      );
      if (error instanceof FetchFailedError && error.status === 404) {
        throw new UnprocessableEntityException({
          message: 'That page was not found',
          errorCode: 'import_not_found',
        });
      }
      throw new BadGatewayException({
        message: "We couldn't open that page. Check the link or enter the details yourself.",
        errorCode: 'import_fetch_failed',
      });
    }

    const parsed = parseEventPage(page.html, page.url);
    if (!parsed.name && !parsed.startsAt) {
      throw new UnprocessableEntityException({
        message: "We couldn't find event details on that page. Enter them yourself.",
        errorCode: 'import_no_event',
      });
    }
    // Prefer the page's canonical link when it's on the same site.
    let sourceUrl = normalizeEventUrl(page.url.toString());
    if (parsed.canonicalUrl) {
      const canonical = normalizeEventUrl(parsed.canonicalUrl);
      if (new URL(canonical).hostname === new URL(sourceUrl).hostname) sourceUrl = canonical;
    }
    return { ...parsed, sourceUrl };
  }

  /** Same link, or a very similar name on the same (Lagos) day. */
  private async findExisting(p: {
    sourceUrl: string;
    name: string | null;
    startsAt: string | null;
  }): Promise<EventDto | null> {
    const [bySource] = await this.db
      .select()
      .from(events)
      .where(eq(events.sourceUrl, p.sourceUrl))
      .limit(1);
    if (bySource) return toEventDto(bySource);
    if (!p.name || !p.startsAt) return null;
    const [similar] = await this.db
      .select()
      .from(events)
      .where(
        and(
          gt(events.startsAt, sql`now()`),
          sql`(${events.startsAt} at time zone 'Africa/Lagos')::date = (${p.startsAt}::timestamptz at time zone 'Africa/Lagos')::date`,
          sql`similarity(${events.name}, ${p.name}) > 0.6`,
        ),
      )
      .orderBy(desc(sql`similarity(${events.name}, ${p.name})`))
      .limit(1);
    return similar ? toEventDto(similar) : null;
  }
}
