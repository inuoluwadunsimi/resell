import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { AuctionsController } from './auctions.controller.js';
import { AuctionsQueries } from './auctions.queries.js';
import { AuctionsScheduler } from './auctions.scheduler.js';
import { AuctionsService } from './auctions.service.js';

@Module({
  imports: [PaymentsModule, ListingsModule],
  controllers: [AuctionsController],
  providers: [AuctionsService, AuctionsQueries, AuctionsScheduler],
  exports: [AuctionsService],
})
export class AuctionsModule {}
