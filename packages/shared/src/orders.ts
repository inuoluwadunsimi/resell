import { z } from 'zod';
import { eventSchema } from './listings.js';

/**
 * awaiting_payment: reserved while the buyer pays by card or transfer (ORDER_PAYMENT_WINDOW_MINUTES).
 * paid: money in escrow, tickets released to the buyer.
 * completed: escrow released to the seller after the event.
 * cancelled: never paid (timed out or the buyer gave up).
 * refunded: a dispute was decided for the buyer; their money went back to where it came from.
 */
export const ORDER_STATUSES = [
  'awaiting_payment',
  'paid',
  'completed',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['wallet', 'paystack'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** How an order was paid: bought outright, or won at auction with money held from bids. */
export const ORDER_PAYMENT_METHODS = [...PAYMENT_METHODS, 'auction'] as const;
export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

export const ORDER_PAYMENT_WINDOW_MINUTES = 20;
/** Sellers are paid this long after the event starts, if nobody has disputed the sale. */
export const RELEASE_HOURS_AFTER_EVENT = 24;

export const createOrderSchema = z.object({ method: z.enum(PAYMENT_METHODS) });
export type CreateOrder = z.infer<typeof createOrderSchema>;

/**
 * Why a buyer disputes a sale. A dispute can be opened any time after paying until escrow is
 * released (RELEASE_HOURS_AFTER_EVENT after the event starts), and stops the release.
 */
export const DISPUTE_REASONS = [
  'not_admitted',
  'invalid_ticket',
  'wrong_ticket',
  'event_cancelled',
  'other',
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  not_admitted: 'I was refused entry with this ticket',
  invalid_ticket: "The ticket file doesn't work or can't be scanned",
  wrong_ticket: "The ticket doesn't match the listing",
  event_cancelled: 'The event was cancelled or postponed',
  other: 'Something else',
};

/** open: escrow frozen until an admin decides. resolved: decided (see outcome). */
export const DISPUTE_STATUSES = ['open', 'resolved'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** refund_buyer: the buyer gets the full amount back to source. release_seller: the sale stands. */
export const DISPUTE_OUTCOMES = ['refund_buyer', 'release_seller'] as const;
export type DisputeOutcome = (typeof DISPUTE_OUTCOMES)[number];

/** Attached to an order so its page can show the dispute state. */
export const orderDisputeSummarySchema = z.object({
  id: z.string(),
  status: z.enum(DISPUTE_STATUSES),
  reason: z.enum(DISPUTE_REASONS),
  outcome: z.enum(DISPUTE_OUTCOMES).nullable(),
});
export type OrderDisputeSummaryDto = z.infer<typeof orderDisputeSummarySchema>;

export const RATING_COMMENT_MAX = 500;

/** Buyers rate the seller once per order, after the event has started. */
export const rateOrderSchema = z.object({
  score: z.number().int().min(1, 'Pick 1 to 5 stars').max(5, 'Pick 1 to 5 stars'),
  comment: z
    .string()
    .trim()
    .max(RATING_COMMENT_MAX, `Keep it under ${RATING_COMMENT_MAX} characters`)
    .optional()
    .transform((c) => c || undefined),
});
export type RateOrder = z.input<typeof rateOrderSchema>;

export const ratingSchema = z.object({
  score: z.number().int(),
  comment: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type RatingDto = z.infer<typeof ratingSchema>;

export const orderTicketSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  contentType: z.string(),
});

export const orderSchema = z.object({
  id: z.string(),
  status: z.enum(ORDER_STATUSES),
  role: z.enum(['buyer', 'seller']),
  listingId: z.string(),
  event: eventSchema,
  ticketCount: z.number().int(),
  ticketType: z.string(),
  seatInfo: z.string().nullable(),
  priceKobo: z.number().int(),
  buyerFeeKobo: z.number().int(),
  totalKobo: z.number().int(),
  /** Seller view only. */
  sellerFeeKobo: z.number().int().nullable(),
  sellerPayoutKobo: z.number().int().nullable(),
  paymentMethod: z.enum(ORDER_PAYMENT_METHODS),
  /** Paystack reference while awaiting payment. */
  paymentReference: z.string().nullable(),
  /** Where to finish paying, while awaiting payment. */
  checkoutUrl: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  paidAt: z.iso.datetime().nullable(),
  releaseAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  cancelledAt: z.iso.datetime().nullable(),
  /** Buyer view, once paid. */
  tickets: z.array(orderTicketSchema),
  dispute: orderDisputeSummarySchema.nullable(),
  /** Buyer view: a dispute can be opened now. */
  canDispute: z.boolean(),
  /** Buyer view: the buyer's rating of the seller. */
  rating: ratingSchema.nullable(),
  /** Buyer view: the seller can be rated now. */
  canRate: z.boolean(),
  refundedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type OrderDto = z.infer<typeof orderSchema>;
