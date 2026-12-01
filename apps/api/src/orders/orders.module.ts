import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { OrdersController } from './orders.controllers.js';
import { OrdersQueries } from './orders.queries.js';
import { OrdersScheduler } from './orders.scheduler.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [PaymentsModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrdersQueries, OrdersScheduler],
  exports: [OrdersService],
})
export class OrdersModule {}
