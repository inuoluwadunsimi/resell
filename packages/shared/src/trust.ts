import { z } from 'zod';
import { eventSchema, sellerStatsSchema } from './listings.js';
import {
  DISPUTE_OUTCOMES,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
  ORDER_PAYMENT_METHODS,
  ORDER_STATUSES,
  ratingSchema,
} from './orders.js';
import { PAYOUT_STATUSES, REFUND_STATUSES } from './payments.js';

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------

export const DISPUTE_PARTIES = ['buyer', 'seller', 'admin'] as const;
export type DisputeParty = (typeof DISPUTE_PARTIES)[number];

export const DISPUTE_MESSAGE_MAX = 2000;
/** Evidence such as a photo of the gate or a screenshot. */
export const DISPUTE_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const DISPUTE_ATTACHMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

const messageBody = z
  .string()
  .trim()
  .min(1, 'Write a message')
  .max(DISPUTE_MESSAGE_MAX, `Keep it under ${DISPUTE_MESSAGE_MAX} characters`);

export const openDisputeSchema = z.object({
  reason: z.enum(DISPUTE_REASONS),
  message: messageBody.min(10, 'Tell us what happened (at least 10 characters)'),
});
export type OpenDispute = z.infer<typeof openDisputeSchema>;

/** Sent as multipart form fields when a file is attached. */
export const disputeMessageSchema = z.object({ message: messageBody });
export type DisputeMessageInput = z.infer<typeof disputeMessageSchema>;

export const resolveDisputeSchema = z.object({
  outcome: z.enum(DISPUTE_OUTCOMES),
  /** Shown to both buyer and seller. */
  note: z.string().trim().min(5, 'Explain the decision').max(DISPUTE_MESSAGE_MAX),
});
export type ResolveDispute = z.infer<typeof resolveDisputeSchema>;

export const disputeMessageDtoSchema = z.object({
  id: z.string(),
  party: z.enum(DISPUTE_PARTIES),
  /** The viewer wrote it. */
  mine: z.boolean(),
  body: z.string(),
  attachment: z
    .object({ name: z.string(), contentType: z.string(), sizeBytes: z.number().int() })
    .nullable(),
  createdAt: z.iso.datetime(),
});
export type DisputeMessageDto = z.infer<typeof disputeMessageDtoSchema>;

export const disputeSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  status: z.enum(DISPUTE_STATUSES),
  reason: z.enum(DISPUTE_REASONS),
  outcome: z.enum(DISPUTE_OUTCOMES).nullable(),
  resolutionNote: z.string().nullable(),
  /** The viewer's side: buyer, seller or admin. */
  viewerParty: z.enum(DISPUTE_PARTIES),
  messages: z.array(disputeMessageDtoSchema),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
});
export type DisputeDto = z.infer<typeof disputeSchema>;

// ---------------------------------------------------------------------------
// Ratings
// ---------------------------------------------------------------------------

export const sellerReviewSchema = ratingSchema.extend({
  eventName: z.string(),
});

export const sellerProfileSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  memberSince: z.iso.datetime(),
  stats: sellerStatsSchema,
  reviews: z.array(sellerReviewSchema),
});
export type SellerProfileDto = z.infer<typeof sellerProfileSchema>;

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const adminSummarySchema = z.object({
  openDisputes: z.number().int(),
  refundsNeedingReview: z.number().int(),
  payoutsNeedingReview: z.number().int(),
  paymentsNeedingReview: z.number().int(),
  /** System ledger balances in kobo, in their normal direction. */
  balances: z.record(z.string(), z.number().int()),
});
export type AdminSummaryDto = z.infer<typeof adminSummarySchema>;

export const adminUserSchema = z.object({
  id: z.string(),
  displayName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.enum(['user', 'admin']),
  status: z.enum(['active', 'suspended']),
  suspendedReason: z.string().nullable(),
  /** Disputes this user lost as a seller. */
  strikes: z.number().int(),
  walletKobo: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type AdminUserDto = z.infer<typeof adminUserSchema>;

export const suspendUserSchema = z.object({
  reason: z.string().trim().min(5, 'Give a reason').max(500),
});
export type SuspendUser = z.infer<typeof suspendUserSchema>;

const party = z.object({ id: z.string(), displayName: z.string().nullable(), strikes: z.number() });

export const adminDisputeListItemSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  status: z.enum(DISPUTE_STATUSES),
  reason: z.enum(DISPUTE_REASONS),
  outcome: z.enum(DISPUTE_OUTCOMES).nullable(),
  eventName: z.string(),
  totalKobo: z.number().int(),
  buyer: party,
  seller: party,
  messageCount: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type AdminDisputeListItemDto = z.infer<typeof adminDisputeListItemSchema>;

export const adminDisputeSchema = disputeSchema.extend({
  order: z.object({
    id: z.string(),
    status: z.enum(ORDER_STATUSES),
    paymentMethod: z.enum(ORDER_PAYMENT_METHODS),
    totalKobo: z.number().int(),
    priceKobo: z.number().int(),
    ticketCount: z.number().int(),
    ticketType: z.string(),
    paidAt: z.iso.datetime().nullable(),
    releaseAt: z.iso.datetime().nullable(),
    ticketsFirstViewedAt: z.iso.datetime().nullable(),
    event: eventSchema,
  }),
  buyer: party,
  seller: party,
  /** Ticket files on the listing, downloadable by admins. */
  tickets: z.array(
    z.object({ id: z.string(), position: z.number().int(), barcodeDetected: z.boolean() }),
  ),
});
export type AdminDisputeDto = z.infer<typeof adminDisputeSchema>;

export const adminRefundSchema = z.object({
  id: z.string(),
  reference: z.string(),
  paymentReference: z.string(),
  userId: z.string(),
  userName: z.string().nullable(),
  amountKobo: z.number().int(),
  reason: z.string(),
  status: z.enum(REFUND_STATUSES),
  failureReason: z.string().nullable(),
  attempts: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type AdminRefundDto = z.infer<typeof adminRefundSchema>;

export const adminPayoutSchema = z.object({
  id: z.string(),
  reference: z.string(),
  userId: z.string(),
  userName: z.string().nullable(),
  amountKobo: z.number().int(),
  reason: z.string(),
  status: z.enum(PAYOUT_STATUSES),
  failureReason: z.string().nullable(),
  attempts: z.number().int(),
  bank: z.string(),
  createdAt: z.iso.datetime(),
});
export type AdminPayoutDto = z.infer<typeof adminPayoutSchema>;

export const adminPaymentSchema = z.object({
  reference: z.string(),
  userId: z.string(),
  userName: z.string().nullable(),
  purpose: z.string(),
  amountKobo: z.number().int(),
  failureReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type AdminPaymentDto = z.infer<typeof adminPaymentSchema>;

/**
 * retry: ask Paystack again (it first checks whether the earlier attempt went through).
 * to_wallet: give up on Paystack and credit the user's wallet. Only after checking the
 * Paystack dashboard that the refund or transfer did not and will not go through.
 */
export const reviewActionSchema = z.object({ action: z.enum(['retry', 'to_wallet']) });
export type ReviewAction = z.infer<typeof reviewActionSchema>;
