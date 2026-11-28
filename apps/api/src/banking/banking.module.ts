import { Module } from '@nestjs/common';
import { PaystackModule } from '../paystack/paystack.module.js';
import { BankAccountsService } from './bank-accounts.service.js';
import { BankAccountsController, BanksController } from './banking.controllers.js';
import { BanksService } from './banks.service.js';

@Module({
  imports: [PaystackModule],
  controllers: [BanksController, BankAccountsController],
  providers: [BanksService, BankAccountsService],
})
export class BankingModule {}
