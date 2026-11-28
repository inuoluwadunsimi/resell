import { z } from 'zod';

export const LISTING_TYPES = ['fixed', 'auction'] as const;
export const listingTypeSchema = z.enum(LISTING_TYPES);
export type ListingType = z.infer<typeof listingTypeSchema>;

export const LISTING_STATUSES = ['draft', 'active', 'sold', 'expired', 'cancelled'] as const;
export const listingStatusSchema = z.enum(LISTING_STATUSES);
export type ListingStatus = z.infer<typeof listingStatusSchema>;
