import { RELEASE_HOURS_AFTER_EVENT, TOPUP_WITHDRAWAL_HOLD_DAYS } from '@resell/shared';

/**
 * Who operates Resell. Fill these in before launch; they appear in the terms, privacy policy
 * and footer.
 */
export const COMPANY = {
  legalName: 'Resell Technologies Limited',
  rcNumber: 'RC [number]',
  address: '[Registered address], Lagos, Nigeria',
  supportEmail: 'support@resell.ng',
  privacyEmail: 'privacy@resell.ng',
};

export const POLICY_DATE = '2 December 2026';

/** Figures quoted in the policies, from the same constants the app enforces. */
export const POLICY = {
  sellerFeePercent: 5,
  buyerFeePercent: 3,
  releaseHours: RELEASE_HOURS_AFTER_EVENT,
  topupHoldDays: TOPUP_WITHDRAWAL_HOLD_DAYS,
};
