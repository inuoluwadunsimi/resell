import { z } from 'zod';
import { eventSchema } from './listings.js';

/**
 * awaiting_payment: reserved while the buyer pays by card or transfer (ORDER_PAYMENT_WINDOW_MINUTES).
 * paid: money in escrow, tickets released to the buyer.
 * completed: escrow released to the seller after the event.
 * cancelled: never paid (timed out or the buyer gave up).
 */
export const ORDER_STATUSES = ['awaiting_payment', 'paid', 'completed', 'cancelled'] as const;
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
  createdAt: z.iso.datetime(),
});
export type OrderDto = z.infer<typeof orderSchema>;
