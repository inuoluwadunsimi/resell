import { z } from 'zod';

export const LISTING_TYPES = ['fixed', 'auction'] as const;
export const listingTypeSchema = z.enum(LISTING_TYPES);
export type ListingType = z.infer<typeof listingTypeSchema>;

/**
 * reserved: a buyer is paying by card or transfer; it returns to active if they don't finish.
 * expired: an auction that ended without a winning bid.
 */
export const LISTING_STATUSES = [
  'draft',
  'active',
  'reserved',
  'sold',
  'expired',
  'cancelled',
] as const;
export const listingStatusSchema = z.enum(LISTING_STATUSES);
export type ListingStatus = z.infer<typeof listingStatusSchema>;
