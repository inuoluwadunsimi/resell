import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { minutes, SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  paymentReferenceSchema,
  topUpSchema,
  type CheckoutDto,
  type PaymentDto,
  type TopUp,
  type WalletDto,
} from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from './payments.service.js';

@Controller('wallet')
export class WalletController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  get(@CurrentUser() user: UserRow): Promise<WalletDto> {
    return this.ledger.wallet(user.id);
  }

  @Throttle({ session: { limit: 10, ttl: minutes(10) } })
  @Post('top-ups')
  topUp(
    @CurrentUser() user: UserRow,
    @Body({ schema: topUpSchema }) body: TopUp,
  ): Promise<CheckoutDto> {
    return this.payments.startWalletTopUp(user, body.amountKobo);
  }
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Polled by the page Paystack returns the customer to. */
  @Throttle({ session: { limit: 60, ttl: minutes(1) } })
  @Get(':reference')
  get(
    @CurrentUser() user: UserRow,
    @Param('reference', { schema: paymentReferenceSchema }) reference: string,
  ): Promise<PaymentDto> {
    return this.payments.getForUser(user.id, reference);
  }

  /** Server-to-server from Paystack: no session, no browser headers, so CSRF checks pass. */
  @Public()
  @SkipThrottle()
  @Post('paystack/webhook')
  @HttpCode(200)
  async paystackWebhook(
    @Req() req: { rawBody?: Buffer },
    @Headers('x-paystack-signature') signature: string | undefined,
  ): Promise<{ received: true }> {
    await this.payments.handlePaystackWebhook(req.rawBody, signature);
    return { received: true };
  }
}
