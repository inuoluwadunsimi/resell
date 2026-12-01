import { z } from 'zod';

/** What a Paystack payment is for. Orders and bids arrive with M4/M5. */
export const PAYMENT_PURPOSES = ['wallet_topup'] as const;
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

export const WALLET_ENTRY_KINDS = ['wallet_topup'] as const;
export type WalletEntryKind = (typeof WALLET_ENTRY_KINDS)[number];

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
  entries: z.array(walletEntrySchema),
});
export type WalletDto = z.infer<typeof walletSchema>;
