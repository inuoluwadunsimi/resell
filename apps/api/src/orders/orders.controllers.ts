import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDisk, serveFile, type StorageDisk } from '@nestjs/storage';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  createOrderSchema,
  type CheckoutDto,
  type CreateOrder,
  type OrderDto,
} from '@resell/shared';
import type { Request, Response } from 'express';
import type { UserRow } from '../db/schema/index.js';
import { TICKETS_DISK } from '../storage/storage.module.js';
import { OrdersQueries } from './orders.queries.js';
import { OrdersService } from './orders.service.js';

@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly queries: OrdersQueries,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
  ) {}

  /** Buy a fixed-price listing. With `paystack`, send the browser to `checkout.authorizationUrl`. */
  @Throttle({ session: { limit: 20, ttl: minutes(10) } })
  @Post('listings/:id/orders')
  async place(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) listingId: string,
    @Body({ schema: createOrderSchema }) body: CreateOrder,
  ): Promise<{ order: OrderDto; checkout: CheckoutDto | null }> {
    const { orderId, checkout } = await this.orders.place(user, listingId, body.method);
    return { order: await this.queries.forParticipant(user.id, orderId), checkout };
  }

  @Get('me/orders')
  mine(@CurrentUser() user: UserRow): Promise<OrderDto[]> {
    return this.queries.forBuyer(user.id);
  }

  @Get('orders/:id')
  get(@CurrentUser() user: UserRow, @Param('id', ParseUUIDPipe) id: string): Promise<OrderDto> {
    return this.queries.forParticipant(user.id, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderDto> {
    await this.orders.cancelByBuyer(user.id, id);
    return this.queries.forParticipant(user.id, id);
  }

  /** The buyer's tickets, once paid. */
  @Throttle({ session: { limit: 60, ttl: minutes(10) } })
  @Get('orders/:id/tickets/:assetId/file')
  async ticketFile(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { key } = await this.orders.ticketFileForBuyer(user.id, id, assetId);
    return serveFile(this.disk, key, {
      req,
      res,
      filename: `ticket-${assetId}`,
      disposition: 'attachment',
    });
  }
}
