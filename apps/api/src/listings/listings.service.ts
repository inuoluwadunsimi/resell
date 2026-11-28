import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { detectContentType, InjectDisk, type StorageDisk } from '@nestjs/storage';
import {
  AUCTION_END_BEFORE_EVENT_MINUTES,
  AUCTION_MAX_DURATION_DAYS,
  AUCTION_MIN_DURATION_MINUTES,
  NEW_SELLER_ACTIVE_LISTING_LIMIT,
  TICKET_CONTENT_TYPES,
  type ListingInput,
} from '@resell/shared';
import { and, count, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm';
import {
  bankAccounts,
  listings,
  ticketAssets,
  ticketFingerprints,
  users,
  type EventRow,
  type ListingRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { EventsService } from '../events/events.service.js';
import { TICKETS_DISK } from '../storage/storage.module.js';
import {
  BarcodeScanner,
  ProtectedPdfError,
  UnreadableFileError,
} from '../tickets/barcode-scanner.js';
import { fingerprintsFor } from '../tickets/fingerprints.js';
import { liveListing } from './listing-conditions.js';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const MINUTE = 60_000;

const unprocessable = (errorCode: string, message: string) =>
  new UnprocessableEntityException({ message, errorCode });

function listingValues(input: ListingInput) {
  const common = {
    eventId: input.eventId,
    type: input.type,
    ticketCount: input.ticketCount,
    ticketType: input.ticketType,
    seatInfo: input.seatInfo || null,
    faceValueKobo: input.faceValueKobo ?? null,
    description: input.description || null,
  };
  return input.type === 'fixed'
    ? {
        ...common,
        priceKobo: input.priceKobo,
        startPriceKobo: null,
        reservePriceKobo: null,
        minIncrementKobo: null,
        auctionEndsAt: null,
      }
    : {
        ...common,
        priceKobo: null,
        startPriceKobo: input.startPriceKobo,
        reservePriceKobo: input.reservePriceKobo ?? null,
        minIncrementKobo: input.minIncrementKobo,
        auctionEndsAt: new Date(input.auctionEndsAt),
      };
}

@Injectable()
export class ListingsService {
  private readonly logger = new Logger(ListingsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
    private readonly events: EventsService,
    private readonly scanner: BarcodeScanner,
  ) {}

  // -------------------------------------------------------------------------
  // Drafts
  // -------------------------------------------------------------------------

  async create(sellerId: string, input: ListingInput): Promise<string> {
    const event = await this.upcomingEvent(input.eventId);
    this.assertTiming(
      input.type,
      input.type === 'auction' ? new Date(input.auctionEndsAt) : null,
      event,
      'draft',
    );
    const [row] = await this.db
      .insert(listings)
      .values({ ...listingValues(input), sellerId })
      .returning({ id: listings.id });
    return row!.id;
  }

  async update(sellerId: string, id: string, input: ListingInput): Promise<void> {
    const event = await this.upcomingEvent(input.eventId);
    this.assertTiming(
      input.type,
      input.type === 'auction' ? new Date(input.auctionEndsAt) : null,
      event,
      'draft',
    );
    await this.db.transaction(async (tx) => {
      await this.lockOwnedDraft(tx, sellerId, id);
      const uploaded = await this.assetCount(tx, id);
      if (input.ticketCount < uploaded) {
        throw unprocessable(
          'ticket_count_below_uploaded',
          `You've uploaded ${uploaded} ticket files. Remove some before lowering the ticket count.`,
        );
      }
      await tx.update(listings).set(listingValues(input)).where(eq(listings.id, id));
    });
  }

  // -------------------------------------------------------------------------
  // Ticket files
  // -------------------------------------------------------------------------

  async addTicket(sellerId: string, listingId: string, file: Buffer): Promise<void> {
    const listing = await this.ownedDraft(sellerId, listingId);
    if ((await this.assetCount(this.db, listingId)) >= listing.ticketCount) {
      throw unprocessable(
        'ticket_files_complete',
        'All ticket files for this listing are already uploaded',
      );
    }

    const contentType = detectContentType(file.subarray(0, 16));
    if (!contentType || !(TICKET_CONTENT_TYPES as readonly string[]).includes(contentType)) {
      throw new UnsupportedMediaTypeException({
        message: 'Upload a PNG, JPEG, WebP or PDF ticket',
        errorCode: 'ticket_file_type',
      });
    }

    let payloads: string[];
    let formats: string[];
    try {
      ({ payloads, formats } = await this.scanner.scan(file, contentType));
    } catch (error) {
      if (error instanceof ProtectedPdfError) {
        throw unprocessable('ticket_pdf_protected', 'Password-protected PDFs are not supported');
      }
      if (error instanceof UnreadableFileError) {
        throw unprocessable(
          'ticket_file_unreadable',
          "We couldn't read this file. Try another format.",
        );
      }
      throw error;
    }
    const { fileSha256, fingerprints } = fingerprintsFor(file, payloads);

    const assetId = randomUUID();
    const key = `listings/${listingId}/${assetId}`;
    await this.disk.put(key, file, { contentType });
    try {
      await this.db.transaction(async (tx) => {
        await this.lockFingerprints(
          tx,
          fingerprints.map((f) => f.hash),
        );
        const locked = await this.lockOwnedDraft(tx, sellerId, listingId);
        const uploaded = await this.assetCount(tx, listingId);
        if (uploaded >= locked.ticketCount) {
          throw unprocessable(
            'ticket_files_complete',
            'All ticket files for this listing are already uploaded',
          );
        }
        await this.assertNoDuplicates(tx, {
          hashes: fingerprints.map((f) => f.hash),
          listingId,
          sellerId,
          includeOwnListing: true,
        });
        const [{ next } = { next: 0 }] = await tx
          .select({ next: sql<number>`coalesce(${max(ticketAssets.position)}, 0) + 1` })
          .from(ticketAssets)
          .where(eq(ticketAssets.listingId, listingId));
        await tx.insert(ticketAssets).values({
          id: assetId,
          listingId,
          position: Number(next),
          storageKey: key,
          contentType,
          sizeBytes: file.length,
          sha256: fileSha256,
          barcodeDetected: payloads.length > 0,
          barcodeFormats: formats,
        });
        await tx
          .insert(ticketFingerprints)
          .values(fingerprints.map((f) => ({ ...f, assetId, listingId })));
      });
    } catch (error) {
      await this.disk
        .delete(key)
        .catch((e: unknown) => this.logger.warn(`Orphaned ticket file ${key}: ${String(e)}`));
      throw error;
    }
  }

  async removeTicket(sellerId: string, listingId: string, assetId: string): Promise<void> {
    const key = await this.db.transaction(async (tx) => {
      await this.lockOwnedDraft(tx, sellerId, listingId);
      const [removed] = await tx
        .delete(ticketAssets)
        .where(and(eq(ticketAssets.id, assetId), eq(ticketAssets.listingId, listingId)))
        .returning({ key: ticketAssets.storageKey });
      if (!removed) throw new NotFoundException('Ticket file not found');
      return removed.key;
    });
    await this.disk.delete(key);
  }

  /** The storage key of a ticket file the seller owns (any status). */
  async ticketFileKey(
    sellerId: string,
    listingId: string,
    assetId: string,
  ): Promise<{ key: string }> {
    const [row] = await this.db
      .select({ key: ticketAssets.storageKey, sellerId: listings.sellerId })
      .from(ticketAssets)
      .innerJoin(listings, eq(listings.id, ticketAssets.listingId))
      .where(and(eq(ticketAssets.id, assetId), eq(ticketAssets.listingId, listingId)));
    if (!row || row.sellerId !== sellerId) throw new NotFoundException('Ticket file not found');
    return { key: row.key };
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async publish(sellerId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Lock the seller first: serialises their publishes, so the active-listing limit holds.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, sellerId)).for('update');
      const listing = await this.lockOwnedDraft(tx, sellerId, id);
      const event = await this.events.getRow(listing.eventId);
      if (!event) throw new NotFoundException('Event not found');
      this.assertTiming(listing.type, listing.auctionEndsAt, event, 'publish');

      if ((await this.assetCount(tx, id)) !== listing.ticketCount) {
        throw unprocessable(
          'ticket_files_missing',
          `Upload ${listing.ticketCount === 1 ? 'the ticket file' : `all ${listing.ticketCount} ticket files`} before publishing`,
        );
      }

      const [payout] = await tx
        .select({ id: bankAccounts.id })
        .from(bankAccounts)
        .where(
          and(
            eq(bankAccounts.userId, sellerId),
            eq(bankAccounts.isDefault, true),
            isNull(bankAccounts.deletedAt),
          ),
        )
        .limit(1);
      if (!payout) {
        throw unprocessable(
          'payout_account_required',
          'Add a payout bank account before publishing',
        );
      }

      // TODO(M4): raise the limit for sellers with completed sales.
      const [active] = await tx
        .select({ n: count() })
        .from(listings)
        .where(and(eq(listings.sellerId, sellerId), liveListing()));
      if ((active?.n ?? 0) >= NEW_SELLER_ACTIVE_LISTING_LIMIT) {
        throw unprocessable(
          'active_listing_limit',
          `New sellers can have up to ${NEW_SELLER_ACTIVE_LISTING_LIMIT} active listings at a time`,
        );
      }

      const hashes = (
        await tx
          .select({ hash: ticketFingerprints.hash })
          .from(ticketFingerprints)
          .where(eq(ticketFingerprints.listingId, id))
      ).map((r) => r.hash);
      await this.lockFingerprints(tx, hashes);
      await this.assertNoDuplicates(tx, {
        hashes,
        listingId: id,
        sellerId,
        includeOwnListing: false,
      });

      await tx
        .update(listings)
        .set({ status: 'active', publishedAt: new Date() })
        .where(eq(listings.id, id));
    });
  }

  async cancel(sellerId: string, id: string): Promise<void> {
    // TODO(M4/M5): refuse once there's a paid order or a bid.
    const [row] = await this.db
      .update(listings)
      .set({ status: 'cancelled', cancelledAt: new Date() })
      .where(
        and(
          eq(listings.id, id),
          eq(listings.sellerId, sellerId),
          or(eq(listings.status, 'draft'), eq(listings.status, 'active')),
        ),
      )
      .returning({ id: listings.id });
    if (!row) {
      const owned = await this.findOwned(sellerId, id);
      throw owned
        ? unprocessable('listing_not_cancellable', `A ${owned.status} listing can't be cancelled`)
        : new NotFoundException('Listing not found');
    }
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private async upcomingEvent(eventId: string): Promise<EventRow> {
    const event = await this.events.getRow(eventId);
    if (!event) throw unprocessable('event_not_found', 'Select an event');
    if (event.startsAt.getTime() <= Date.now())
      throw unprocessable('event_started', 'This event has already started');
    return event;
  }

  private assertTiming(
    type: ListingRow['type'],
    endsAt: Date | null,
    event: EventRow,
    stage: 'draft' | 'publish',
  ) {
    const now = Date.now();
    if (event.startsAt.getTime() <= now)
      throw unprocessable('event_started', 'This event has already started');
    if (type !== 'auction' || !endsAt) return;
    const end = endsAt.getTime();
    const latest = event.startsAt.getTime() - AUCTION_END_BEFORE_EVENT_MINUTES * MINUTE;
    if (end > latest) {
      throw unprocessable(
        'auction_ends_too_late',
        `The auction must end at least ${AUCTION_END_BEFORE_EVENT_MINUTES} minutes before the event starts`,
      );
    }
    // Drafts may be saved with any future end; publishing needs a real auction window.
    const earliest = now + (stage === 'publish' ? AUCTION_MIN_DURATION_MINUTES * MINUTE : 0);
    if (end <= earliest) {
      throw unprocessable(
        'auction_ends_too_soon',
        `The auction must run for at least ${AUCTION_MIN_DURATION_MINUTES} minutes`,
      );
    }
    if (stage === 'publish' && end > now + AUCTION_MAX_DURATION_DAYS * 24 * 60 * MINUTE) {
      throw unprocessable(
        'auction_too_long',
        `Auctions can run for at most ${AUCTION_MAX_DURATION_DAYS} days`,
      );
    }
  }

  private async findOwned(sellerId: string, id: string): Promise<ListingRow | undefined> {
    const [row] = await this.db.select().from(listings).where(eq(listings.id, id));
    return row && row.sellerId === sellerId ? row : undefined;
  }

  private async ownedDraft(sellerId: string, id: string): Promise<ListingRow> {
    const row = await this.findOwned(sellerId, id);
    if (!row) throw new NotFoundException('Listing not found');
    if (row.status !== 'draft') throw this.notDraft();
    return row;
  }

  private async lockOwnedDraft(tx: Tx, sellerId: string, id: string): Promise<ListingRow> {
    const [row] = await tx.select().from(listings).where(eq(listings.id, id)).for('update');
    if (!row || row.sellerId !== sellerId) throw new NotFoundException('Listing not found');
    if (row.status !== 'draft') throw this.notDraft();
    return row;
  }

  private notDraft() {
    return new ForbiddenException({
      message: 'Only draft listings can be edited. Cancel it and create a new one instead.',
      errorCode: 'listing_not_draft',
    });
  }

  private async assetCount(db: Pick<Database, 'select'>, listingId: string): Promise<number> {
    const [row] = await db
      .select({ n: count() })
      .from(ticketAssets)
      .where(eq(ticketAssets.listingId, listingId));
    return row?.n ?? 0;
  }

  /** Per-fingerprint transaction locks (sorted, so concurrent callers can't deadlock). */
  private async lockFingerprints(tx: Tx, hashes: string[]): Promise<void> {
    for (const hash of [...new Set(hashes)].sort()) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${hash}, 7101))`);
    }
  }

  /**
   * A ticket may be on one live listing only. Conflicts: any active or sold listing; another
   * seller's draft; and (on upload) the same listing, to stop the same ticket counting twice.
   * Cancelled and expired listings release their tickets.
   */
  private async assertNoDuplicates(
    tx: Tx,
    opts: { hashes: string[]; listingId: string; sellerId: string; includeOwnListing: boolean },
  ): Promise<void> {
    if (!opts.hashes.length) return;
    const [conflict] = await tx
      .select({ listingId: listings.id })
      .from(ticketFingerprints)
      .innerJoin(listings, eq(listings.id, ticketFingerprints.listingId))
      .where(
        and(
          inArray(ticketFingerprints.hash, opts.hashes),
          or(
            ...(opts.includeOwnListing ? [eq(listings.id, opts.listingId)] : []),
            and(
              ne(listings.id, opts.listingId),
              or(
                inArray(listings.status, ['active', 'sold']),
                and(eq(listings.status, 'draft'), ne(listings.sellerId, opts.sellerId)),
              ),
            ),
          ),
        ),
      )
      .limit(1);
    if (!conflict) return;
    throw new ConflictException(
      conflict.listingId === opts.listingId
        ? {
            message: "You've already uploaded this ticket to this listing",
            errorCode: 'ticket_duplicate_in_listing',
          }
        : {
            message: 'This ticket is already listed on Resell',
            errorCode: 'ticket_already_listed',
          },
    );
  }
}
