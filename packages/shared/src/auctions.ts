import { z } from 'zod';
import { MAX_PRICE_KOBO, publicListingSchema } from './listings.js';
import { PAYMENT_METHODS } from './orders.js';
import { REFUND_STATUSES } from './payments.js';

/**
 * A bid placed in the last AUCTION_SNIPE_WINDOW_MINUTES pushes the end out to that long after
 * the bid, so nobody wins by bidding in the final second. Never past the latest allowed end.
 */
export const AUCTION_SNIPE_WINDOW_MINUTES = 5;

/** How long a bidder has to finish paying on Paystack before the pending bid lapses. */
export const BID_PAYMENT_WINDOW_MINUTES = 20;

/**
 * active: in the auction, money held (leading or outbid).
 * withdrawn: outbid and the bidder took their money back.
 * won / lost: the auction closed.
 */
export const BID_STATUSES = ['active', 'withdrawn', 'won', 'lost'] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

/**
 * One payment towards a bid. A raise only needs the difference, so a bid is backed by one or
 * more fundings.
 * pending: waiting on Paystack. held: backing the bid. applied: paid for the won tickets.
 * released: wallet money returned to the wallet. refunded: sent back to the card or account.
 * void: never paid (lapsed or replaced by a newer bid).
 */
export const BID_FUNDING_STATUSES = [
  'pending',
  'held',
  'applied',
  'released',
  'refunded',
  'void',
] as const;
export type BidFundingStatus = (typeof BID_FUNDING_STATUSES)[number];

export const placeBidSchema = z.object({
  amountKobo: z
    .number()
    .int('Amount must be in whole kobo')
    .positive()
    .max(MAX_PRICE_KOBO, 'Maximum is ₦100,000,000'),
  method: z.enum(PAYMENT_METHODS),
});
export type PlaceBid = z.infer<typeof placeBidSchema>;

export const bidHistoryEntrySchema = z.object({
  /** "Bidder 1", "Bidder 2"... in order of first bid; never the bidder's name. */
  bidder: z.string(),
  amountKobo: z.number().int(),
  /** The viewer's own bid. */
  mine: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type BidHistoryEntryDto = z.infer<typeof bidHistoryEntrySchema>;

export const bidFundingSchema = z.object({
  id: z.string(),
  source: z.enum(PAYMENT_METHODS),
  status: z.enum(BID_FUNDING_STATUSES),
  amountKobo: z.number().int(),
  /** Paystack-funded money on its way back. */
  refundStatus: z.enum(REFUND_STATUSES).nullable(),
  createdAt: z.iso.datetime(),
});
export type BidFundingDto = z.infer<typeof bidFundingSchema>;

/** The viewer's own bid on an auction. */
export const myBidSchema = z.object({
  status: z.enum(BID_STATUSES),
  amountKobo: z.number().int(),
  /** Money currently held for this bid (bid plus buyer fee). */
  heldKobo: z.number().int(),
  leading: z.boolean(),
  /** A Paystack payment the bidder started but hasn't finished. */
  pendingPayment: z
    .object({
      reference: z.string(),
      amountKobo: z.number().int(),
      bidKobo: z.number().int(),
      checkoutUrl: z.string().nullable(),
      expiresAt: z.iso.datetime(),
    })
    .nullable(),
  fundings: z.array(bidFundingSchema),
  /** Set when the bidder won. */
  orderId: z.string().nullable(),
});
export type MyBidDto = z.infer<typeof myBidSchema>;

export const auctionSchema = z.object({
  listingId: z.string(),
  status: z.enum(['open', 'ended']),
  endsAt: z.iso.datetime(),
  startPriceKobo: z.number().int(),
  minIncrementKobo: z.number().int(),
  currentBidKobo: z.number().int().nullable(),
  /** The lowest bid that would be accepted now. */
  minNextBidKobo: z.number().int(),
  bidCount: z.number().int(),
  bidderCount: z.number().int(),
  /** Null when the seller set no reserve. The reserve amount itself is never shown. */
  reserveMet: z.boolean().nullable(),
  /** Buyer fee rate, so the page can show what a bid costs in total. */
  buyerFeeBps: z.number().int(),
  history: z.array(bidHistoryEntrySchema),
  myBid: myBidSchema.nullable(),
});
export type AuctionDto = z.infer<typeof auctionSchema>;

export const bidResultSchema = z.object({
  auction: auctionSchema,
  /** Present when the bidder must finish paying on Paystack. */
  checkout: z.object({ reference: z.string(), authorizationUrl: z.string() }).nullable(),
});
export type BidResultDto = z.infer<typeof bidResultSchema>;

export const myBidListItemSchema = z.object({
  listing: publicListingSchema,
  myBid: myBidSchema,
  currentBidKobo: z.number().int().nullable(),
});
export type MyBidListItemDto = z.infer<typeof myBidListItemSchema>;
