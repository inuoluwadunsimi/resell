import { Module } from '@nestjs/common';
import { LedgerService } from '../ledger/ledger.service.js';
import { PaystackModule } from '../paystack/paystack.module.js';
import { PaymentsController, WalletController } from './payments.controllers.js';
import { PaymentsReconciler } from './payments.reconciler.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [PaystackModule],
  controllers: [WalletController, PaymentsController],
  providers: [LedgerService, PaymentsService, PaymentsReconciler],
  exports: [LedgerService, PaymentsService],
})
export class PaymentsModule {}
