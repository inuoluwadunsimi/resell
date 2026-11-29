import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { HttpCode } from '@nestjs/common';
import { hours, minutes, Throttle } from '@nestjs/throttler';
import {
  createEventSchema,
  eventSearchQuerySchema,
  importEventSchema,
  type ImportEvent,
  type ImportedEventDto,
  type CreateEvent,
  type EventDetailDto,
  type EventDto,
  type EventSearchQuery,
  type EventSummaryDto,
} from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { ListingsQueries } from '../listings/listings.queries.js';
import { EventsService, toEventDto } from './events.service.js';
import { EventImporter } from './import/event-importer.service.js';

type Page = { items: EventSummaryDto[]; nextOffset: number | null };

@Controller('events')
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly listings: ListingsQueries,
    private readonly importer: EventImporter,
  ) {}

  /** Prefill event details from a ticketing/event page link. Creates nothing. */
  @Throttle({ session: { limit: 20, ttl: minutes(10) } })
  @Post('import')
  @HttpCode(200)
  import(@Body({ schema: importEventSchema }) body: ImportEvent): Promise<ImportedEventDto> {
    return this.importer.import(body.url);
  }

  /** Browse: upcoming events that have tickets for sale. */
  @Public()
  @Get()
  browse(@Query({ schema: eventSearchQuerySchema }) query: EventSearchQuery): Promise<Page> {
    return this.events.search(query, { withListingsOnly: true });
  }

  /** Seller's event picker: every upcoming event, so sellers reuse instead of duplicating. */
  @Get('lookup')
  lookup(@Query({ schema: eventSearchQuerySchema }) query: EventSearchQuery): Promise<Page> {
    return this.events.search(query, { withListingsOnly: false });
  }

  @Throttle({ session: { limit: 10, ttl: hours(1) } })
  @Post()
  create(
    @CurrentUser() user: UserRow,
    @Body({ schema: createEventSchema }) body: CreateEvent,
  ): Promise<EventDto> {
    return this.events.create(user.id, body);
  }

  @Public()
  @Get(':slug')
  async detail(@Param('slug') slug: string): Promise<EventDetailDto> {
    const event = await this.events.getBySlug(slug);
    return { event: toEventDto(event), listings: await this.listings.liveForEvent(event.id) };
  }
}
