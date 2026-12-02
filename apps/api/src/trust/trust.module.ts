import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { DisputesQueries } from './disputes.queries.js';
import { DisputesService } from './disputes.service.js';
import { RatingsService } from './ratings.service.js';
import { TrustController } from './trust.controller.js';

@Module({
  imports: [PaymentsModule],
  controllers: [TrustController],
  providers: [DisputesService, DisputesQueries, RatingsService],
  exports: [DisputesService, DisputesQueries],
})
export class TrustModule {}
