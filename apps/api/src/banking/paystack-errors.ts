import { BadGatewayException, UnprocessableEntityException } from '@nestjs/common';
import { UpstreamError } from '../common/http.js';

/** Paystack rejected the account details (vs. Paystack being unavailable). */
export function mapResolveError(error: unknown): never {
  if (error instanceof UpstreamError && [400, 404, 422].includes(error.status)) {
    throw new UnprocessableEntityException({
      message: "We couldn't verify this account. Check the account number and bank.",
      errorCode: 'bank_account_unresolved',
    });
  }
  return mapPaystackError(error);
}

export function mapPaystackError(error: unknown): never {
  if (error instanceof UpstreamError) {
    throw new BadGatewayException({
      message: 'Bank verification is temporarily unavailable. Please try again shortly.',
      errorCode: 'paystack_unavailable',
    });
  }
  throw error;
}
