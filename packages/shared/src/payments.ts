import { z } from 'zod';

/** What a Paystack payment is for. */
export const PAYMENT_PURPOSES = ['wallet_topup', 'order', 'bid'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

/**
 * pending: waiting on the customer or Paystack.
 * succeeded: money received and posted to the ledger.
 * failed / abandoned: nothing received (abandoned = never completed within 24h).
 * needs_review: Paystack reports money we can't match (wrong amount or currency); not credited.
 */
export const PAYMENT_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'abandoned',
  'needs_review',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** ₦500 to ₦5,000,000 per top-up. */
export const MIN_TOPUP_KOBO = 50_000;
export const MAX_TOPUP_KOBO = 500_000_000;

export const topUpSchema = z.object({
  amountKobo: z
    .number()
    .int()
    .min(MIN_TOPUP_KOBO, 'The minimum top-up is ₦500')
    .max(MAX_TOPUP_KOBO, 'The maximum top-up is ₦5,000,000'),
});
export type TopUp = z.infer<typeof topUpSchema>;

export const paymentReferenceSchema = z.string().regex(/^rs_[a-z0-9]{20}$/);

export const paymentSchema = z.object({
  reference: z.string(),
  purpose: z.enum(PAYMENT_PURPOSES),
  status: z.enum(PAYMENT_STATUSES),
  amountKobo: z.number().int(),
  orderId: z.string().nullable(),
  /** Bid payments: the auction they raise a bid on. */
  listingId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  paidAt: z.iso.datetime().nullable(),
});
export type PaymentDto = z.infer<typeof paymentSchema>;

export const checkoutSchema = z.object({
  reference: z.string(),
  /** Paystack's hosted checkout; send the browser here. */
  authorizationUrl: z.url(),
});
export type CheckoutDto = z.infer<typeof checkoutSchema>;

/** Kinds of ledger transaction. Those touching a wallet show in its history. */
export const LEDGER_KINDS = [
  'wallet_topup',
  'order_payment',
  'order_release',
  'order_refund',
  'payout',
  'payout_settled',
  'payout_returned',
  'bid_hold',
  'bid_release',
  'auction_win',
  'refund',
  'refund_settled',
  'refund_returned',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const WALLET_ENTRY_KINDS = LEDGER_KINDS;
export type WalletEntryKind = LedgerKind;

export const walletEntrySchema = z.object({
  id: z.string(),
  kind: z.enum(WALLET_ENTRY_KINDS),
  /** Positive adds to the balance, negative takes from it. */
  amountKobo: z.number().int(),
  description: z.string(),
  createdAt: z.iso.datetime(),
});
export type WalletEntryDto = z.infer<typeof walletEntrySchema>;

export const walletSchema = z.object({
  balanceKobo: z.number().int(),
  /** Balance minus top-ups from the last TOPUP_WITHDRAWAL_HOLD_DAYS days. */
  withdrawableKobo: z.number().int(),
  entries: z.array(walletEntrySchema),
});
export type WalletDto = z.infer<typeof walletSchema>;

// ---------------------------------------------------------------------------
// Payouts (money out: seller earnings and wallet withdrawals)
// ---------------------------------------------------------------------------

export const PAYOUT_STATUSES = [
  'pending',
  'processing',
  'succeeded',
  'failed',
  'reversed',
  'needs_review',
] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];
export const PAYOUT_REASONS = ['withdrawal', 'sale'] as const;
export type PayoutReason = (typeof PAYOUT_REASONS)[number];

export const MIN_WITHDRAWAL_KOBO = 100_000;
/**
 * Topped-up money can be spent at once but only withdrawn after this many days, so a stolen
 * card can't be cashed out to a bank account before the chargeback arrives.
 */
export const TOPUP_WITHDRAWAL_HOLD_DAYS = 7;

export const withdrawSchema = z.object({
  amountKobo: z.number().int().min(MIN_WITHDRAWAL_KOBO, 'The minimum withdrawal is ₦1,000'),
  /** Defaults to the user's default payout account. */
  bankAccountId: z.uuid().optional(),
});
export type Withdraw = z.infer<typeof withdrawSchema>;

export const payoutSchema = z.object({
  id: z.string(),
  reason: z.enum(PAYOUT_REASONS),
  status: z.enum(PAYOUT_STATUSES),
  amountKobo: z.number().int(),
  bankName: z.string(),
  accountNumberLast4: z.string(),
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
});
export type PayoutDto = z.infer<typeof payoutSchema>;

// ---------------------------------------------------------------------------
// Refunds (money back to the card or account it came from)
// ---------------------------------------------------------------------------

/**
 * pending: created, not yet accepted by Paystack.
 * processing: Paystack is sending it back (can take days for cards).
 * processed: the customer has it.
 * failed: Paystack couldn't refund; the money went to the user's wallet instead.
 * needs_review: Paystack needs more details (e.g. a transfer refund without account details).
 */
export const REFUND_STATUSES = [
  'pending',
  'processing',
  'processed',
  'failed',
  'needs_review',
] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
