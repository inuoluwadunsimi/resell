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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectDisk, serveFile, type StorageDisk } from '@nestjs/storage';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  DISPUTE_ATTACHMENT_MAX_BYTES,
  disputeMessageSchema,
  openDisputeSchema,
  rateOrderSchema,
  type DisputeDto,
  type DisputeMessageInput,
  type OpenDispute,
  type RateOrder,
  type SellerProfileDto,
} from '@resell/shared';
import type { Request, Response } from 'express';
import type { UserRow } from '../db/schema/index.js';
import { TICKETS_DISK } from '../storage/storage.module.js';
import { DisputesQueries } from './disputes.queries.js';
import { DisputesService } from './disputes.service.js';
import { RatingsService } from './ratings.service.js';

@Controller()
export class TrustController {
  constructor(
    private readonly disputes: DisputesService,
    private readonly queries: DisputesQueries,
    private readonly ratings: RatingsService,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
  ) {}

  /** The buyer reports a problem with a paid order. Holds the seller's payout. */
  @Throttle({ session: { limit: 10, ttl: minutes(10) } })
  @Post('orders/:id/dispute')
  async open(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body({ schema: openDisputeSchema }) body: OpenDispute,
  ): Promise<DisputeDto> {
    await this.disputes.open(user, orderId, body);
    return this.dispute(user, orderId);
  }

  /** Buyer, seller and admins. */
  @Get('orders/:id/dispute')
  async dispute(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) orderId: string,
  ): Promise<DisputeDto> {
    const { dispute, party } = await this.disputes.access(user, orderId);
    return this.queries.view(dispute, party, user.id);
  }

  /** A message, optionally with one photo or PDF as multipart field `file`. */
  @Throttle({ session: { limit: 30, ttl: minutes(10) } })
  @Post('orders/:id/dispute/messages')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: DISPUTE_ATTACHMENT_MAX_BYTES, files: 1, fields: 1 },
    }),
  )
  async message(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body({ schema: disputeMessageSchema }) body: DisputeMessageInput,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<DisputeDto> {
    await this.disputes.postMessage(
      user,
      orderId,
      body.message,
      file?.buffer?.length ? file : undefined,
    );
    return this.dispute(user, orderId);
  }

  @Get('orders/:id/dispute/messages/:messageId/attachment')
  async attachment(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { key, name } = await this.disputes.attachment(user, orderId, messageId);
    return serveFile(this.disk, key, { req, res, filename: name, disposition: 'attachment' });
  }

  @Throttle({ session: { limit: 20, ttl: minutes(10) } })
  @Post('orders/:id/rating')
  @HttpCode(204)
  async rate(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) orderId: string,
    @Body({ schema: rateOrderSchema }) body: RateOrder,
  ): Promise<void> {
    await this.ratings.rate(user, orderId, body);
  }

  @Public()
  @Get('sellers/:id')
  seller(@Param('id', ParseUUIDPipe) id: string): Promise<SellerProfileDto> {
    return this.ratings.sellerProfile(id);
  }
}
