import { z } from 'zod';
import { LISTING_STATUSES, LISTING_TYPES } from './domain.js';

// ---------------------------------------------------------------------------
// Limits (shared so the web app validates exactly like the API)
// ---------------------------------------------------------------------------

export const MAX_TICKETS_PER_LISTING = 10;
/** ₦100 */
export const MIN_PRICE_KOBO = 10_000;
/** ₦100,000,000 */
export const MAX_PRICE_KOBO = 10_000_000_000;
export const TICKET_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const TICKET_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;
export const AUCTION_MIN_DURATION_MINUTES = 60;
export const AUCTION_MAX_DURATION_DAYS = 14;
/** Auctions must close at least this long before the event starts. */
export const AUCTION_END_BEFORE_EVENT_MINUTES = 60;

const koboPrice = z
  .number()
  .int('Amount must be in whole kobo')
  .min(MIN_PRICE_KOBO, 'Minimum is ₦100')
  .max(MAX_PRICE_KOBO, 'Maximum is ₦100,000,000');

const isoDateTime = z.iso.datetime({ offset: true, message: 'Enter a valid date and time' });

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export const EVENT_CATEGORIES = [
  'concert',
  'festival',
  'comedy',
  'sports',
  'theatre',
  'conference',
  'party',
  'other',
] as const;
export const eventCategorySchema = z.enum(EVENT_CATEGORIES);
export type EventCategory = z.infer<typeof eventCategorySchema>;

export const createEventSchema = z.object({
  name: z.string().trim().min(3, 'At least 3 characters').max(120),
  venue: z.string().trim().min(2, 'Enter the venue').max(120),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  startsAt: isoDateTime,
  category: eventCategorySchema,
  /** Set when the details were imported from a link (see importEventSchema). */
  sourceUrl: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .optional(),
});
export type CreateEvent = z.infer<typeof createEventSchema>;

export const eventSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  venue: z.string(),
  city: z.string(),
  startsAt: z.string(),
  category: eventCategorySchema,
});
export type EventDto = z.infer<typeof eventSchema>;

export const eventSummarySchema = eventSchema.extend({
  activeListingCount: z.number().int(),
  /** Lowest current asking price across active listings (fixed price or auction floor). */
  minPriceKobo: z.number().int().nullable(),
});
export type EventSummaryDto = z.infer<typeof eventSummarySchema>;

export const eventSearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(60).optional(),
  category: eventCategorySchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
export type EventSearchQuery = z.infer<typeof eventSearchQuerySchema>;

export const paginatedSchema = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextOffset: z.number().int().nullable() });

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

export const listingTypeEnum = z.enum(LISTING_TYPES);
export const listingStatusEnum = z.enum(LISTING_STATUSES);

const listingDetails = {
  eventId: z.uuid('Select an event'),
  ticketCount: z.number().int().min(1).max(MAX_TICKETS_PER_LISTING),
  ticketType: z.string().trim().min(1, 'e.g. Regular, VIP, Table').max(60),
  seatInfo: z.string().trim().max(120).optional(),
  faceValueKobo: z.number().int().min(0).max(MAX_PRICE_KOBO).optional(),
  description: z.string().trim().max(1000).optional(),
};

export const listingInputSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('fixed'), ...listingDetails, priceKobo: koboPrice }),
    z.object({
      type: z.literal('auction'),
      ...listingDetails,
      startPriceKobo: koboPrice,
      reservePriceKobo: koboPrice.optional(),
      minIncrementKobo: koboPrice,
      auctionEndsAt: isoDateTime,
    }),
  ])
  .superRefine((value, ctx) => {
    if (
      value.type === 'auction' &&
      value.reservePriceKobo !== undefined &&
      value.reservePriceKobo < value.startPriceKobo
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['reservePriceKobo'],
        message: 'Reserve price must be at least the starting price',
      });
    }
  });
export type ListingInput = z.infer<typeof listingInputSchema>;

export const ticketAssetSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  /** A barcode/QR was read from the file and fingerprinted for duplicate detection. */
  barcodeDetected: z.boolean(),
  createdAt: z.string(),
});
export type TicketAssetDto = z.infer<typeof ticketAssetSchema>;

/** Seller reputation, shown on listings. */
export const sellerStatsSchema = z.object({
  /** Average score to one decimal; null until rated. */
  rating: z.number().nullable(),
  ratingCount: z.number().int(),
  /** Sales completed (escrow released). */
  salesCount: z.number().int(),
});
export type SellerStatsDto = z.infer<typeof sellerStatsSchema>;

/** What anyone can see about a listing. Never includes ticket files or the reserve price. */
export const publicListingSchema = z.object({
  id: z.string(),
  type: listingTypeEnum,
  status: listingStatusEnum,
  event: eventSchema,
  seller: z.object({ id: z.string(), displayName: z.string() }).extend(sellerStatsSchema.shape),
  ticketCount: z.number().int(),
  ticketType: z.string(),
  seatInfo: z.string().nullable(),
  faceValueKobo: z.number().int().nullable(),
  description: z.string().nullable(),
  priceKobo: z.number().int().nullable(),
  startPriceKobo: z.number().int().nullable(),
  minIncrementKobo: z.number().int().nullable(),
  hasReserve: z.boolean(),
  auctionEndsAt: z.string().nullable(),
  /** Auctions: the leading bid, if any. */
  currentBidKobo: z.number().int().nullable(),
  bidCount: z.number().int(),
  publishedAt: z.string().nullable(),
  /** Every ticket file had a readable barcode at upload. */
  ticketsVerified: z.boolean(),
});
export type PublicListingDto = z.infer<typeof publicListingSchema>;

/** The live order on a seller's listing (reserved, sold or paid out). */
export const listingSaleSchema = z.object({
  orderId: z.string(),
  status: z.enum(['awaiting_payment', 'paid', 'completed', 'cancelled', 'refunded']),
  /** A buyer dispute is open: payout is on hold. */
  disputed: z.boolean(),
  sellerPayoutKobo: z.number().int(),
  paidAt: z.string().nullable(),
  releaseAt: z.string().nullable(),
  completedAt: z.string().nullable(),
});
export type ListingSaleDto = z.infer<typeof listingSaleSchema>;

export const sellerListingSchema = publicListingSchema.extend({
  reservePriceKobo: z.number().int().nullable(),
  tickets: z.array(ticketAssetSchema),
  sale: listingSaleSchema.nullable(),
  createdAt: z.string(),
});
export type SellerListingDto = z.infer<typeof sellerListingSchema>;

export const eventDetailSchema = z.object({
  event: eventSchema,
  listings: z.array(publicListingSchema),
});
export type EventDetailDto = z.infer<typeof eventDetailSchema>;

// ---------------------------------------------------------------------------
// Event import from a link
// ---------------------------------------------------------------------------

export const importEventSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2048)
    .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`))
    .pipe(z.url({ protocol: /^https?$/, message: 'Paste a link to the event page' })),
});
export type ImportEvent = z.infer<typeof importEventSchema>;

export const importedEventSchema = z.object({
  /** Canonical link the details came from; send it back as `sourceUrl` when creating. */
  sourceUrl: z.string(),
  name: z.string().nullable(),
  venue: z.string().nullable(),
  city: z.string().nullable(),
  startsAt: z.string().nullable(),
  category: eventCategorySchema.nullable(),
  imageUrl: z.string().nullable(),
  /** An event we already have for this link (or same name and day): pick it instead. */
  existingEvent: eventSchema.nullable(),
  /** Fields the seller still has to fill in. */
  missing: z.array(z.enum(['name', 'venue', 'city', 'startsAt', 'category'])),
});
export type ImportedEventDto = z.infer<typeof importedEventSchema>;
