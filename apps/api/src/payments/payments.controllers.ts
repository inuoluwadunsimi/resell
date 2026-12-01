import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { minutes, SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  paymentReferenceSchema,
  topUpSchema,
  type CheckoutDto,
  type PaymentDto,
  type PayoutDto,
  type TopUp,
  type WalletDto,
  type Withdraw,
  withdrawSchema,
} from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaymentsService } from './payments.service.js';
import { PaystackWebhookService } from './paystack-webhook.service.js';
import { PayoutsService } from './payouts.service.js';

@Controller('wallet')
export class WalletController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
  ) {}

  @Get()
  async get(@CurrentUser() user: UserRow): Promise<WalletDto> {
    const wallet = await this.ledger.wallet(user.id);
    const withdrawableKobo = await this.payouts.withdrawable(
      user.id,
      undefined,
      wallet.balanceKobo,
    );
    return { ...wallet, withdrawableKobo };
  }

  @Get('payouts')
  payoutHistory(@CurrentUser() user: UserRow): Promise<PayoutDto[]> {
    return this.payouts.listForUser(user.id);
  }

  @Throttle({ session: { limit: 5, ttl: minutes(10) } })
  @Post('withdrawals')
  withdraw(
    @CurrentUser() user: UserRow,
    @Body({ schema: withdrawSchema }) body: Withdraw,
  ): Promise<PayoutDto> {
    return this.payouts.withdraw(user.id, body);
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
  constructor(
    private readonly payments: PaymentsService,
    private readonly webhooks: PaystackWebhookService,
  ) {}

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
    await this.webhooks.handle(req.rawBody, signature);
    return { received: true };
  }
}
