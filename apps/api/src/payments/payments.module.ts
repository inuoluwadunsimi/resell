import { Module } from '@nestjs/common';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaystackModule } from '../paystack/paystack.module.js';
import { PaymentsController, WalletController } from './payments.controllers.js';
import { PaymentsReconciler } from './payments.reconciler.js';
import { PaymentsService } from './payments.service.js';
import { PaystackWebhookService } from './paystack-webhook.service.js';
import { PayoutsService } from './payouts.service.js';
import { RefundsService } from './refunds.service.js';

@Module({
  imports: [PaystackModule],
  controllers: [WalletController, PaymentsController],
  providers: [
    LedgerService,
    PaymentsService,
    PayoutsService,
    RefundsService,
    PaystackWebhookService,
    PaymentsReconciler,
  ],
  exports: [LedgerService, PaymentsService, PayoutsService, RefundsService],
})
export class PaymentsModule {}
