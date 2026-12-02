import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { InjectDisk, serveFile, type StorageDisk } from '@nestjs/storage';
import {
  DISPUTE_STATUSES,
  resolveDisputeSchema,
  reviewActionSchema,
  suspendUserSchema,
  type AdminDisputeDto,
  type AdminDisputeListItemDto,
  type AdminPaymentDto,
  type AdminPayoutDto,
  type AdminRefundDto,
  type AdminSummaryDto,
  type AdminUserDto,
  type ResolveDispute,
  type ReviewAction,
  type SuspendUser,
} from '@resell/shared';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { disputes, orders, ticketAssets, type UserRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { TICKETS_DISK } from '../storage/storage.module.js';
import { DisputesQueries } from '../trust/disputes.queries.js';
import { DisputesService } from '../trust/disputes.service.js';
import { AdminOnly } from './admin.guard.js';
import { AdminService } from './admin.service.js';

const disputeListQuery = z.object({ status: z.enum(DISPUTE_STATUSES).optional() });
const userSearchQuery = z.object({ q: z.string().max(100).optional() });

@AdminOnly()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly disputes: DisputesService,
    private readonly disputeQueries: DisputesQueries,
    @InjectDrizzle() private readonly db: Database,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
  ) {}

  @Get('summary')
  summary(): Promise<AdminSummaryDto> {
    return this.admin.summary();
  }

  @Get('disputes')
  disputeList(
    @Query({ schema: disputeListQuery }) query: z.infer<typeof disputeListQuery>,
  ): Promise<AdminDisputeListItemDto[]> {
    return this.disputeQueries.adminList(query.status);
  }

  @Get('disputes/:id')
  dispute(
    @CurrentUser() admin: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AdminDisputeDto> {
    return this.disputeQueries.adminDetail(id, admin.id);
  }

  @Post('disputes/:id/resolve')
  async resolve(
    @CurrentUser() admin: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: resolveDisputeSchema }) body: ResolveDispute,
  ): Promise<AdminDisputeDto> {
    await this.disputes.resolve(admin, id, body);
    return this.disputeQueries.adminDetail(id, admin.id);
  }

  /** The disputed listing's ticket files, to check against the buyer's complaint. */
  @Get('disputes/:id/tickets/:assetId/file')
  async ticketFile(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const [row] = await this.db
      .select({ key: ticketAssets.storageKey })
      .from(disputes)
      .innerJoin(orders, eq(orders.id, disputes.orderId))
      .innerJoin(
        ticketAssets,
        and(eq(ticketAssets.listingId, orders.listingId), eq(ticketAssets.id, assetId)),
      )
      .where(eq(disputes.id, id));
    if (!row) throw new NotFoundException('Ticket not found');
    return serveFile(this.disk, row.key, {
      req,
      res,
      filename: `ticket-${assetId}`,
      disposition: 'attachment',
    });
  }

  @Get('users')
  users(
    @Query({ schema: userSearchQuery }) query: z.infer<typeof userSearchQuery>,
  ): Promise<AdminUserDto[]> {
    return this.admin.users(query.q);
  }

  @Get('users/:id')
  user(@Param('id', ParseUUIDPipe) id: string): Promise<AdminUserDto> {
    return this.admin.user(id);
  }

  @Post('users/:id/suspend')
  async suspend(
    @CurrentUser() admin: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: suspendUserSchema }) body: SuspendUser,
  ): Promise<AdminUserDto> {
    await this.admin.suspend(admin, id, body.reason);
    return this.admin.user(id);
  }

  @Post('users/:id/reinstate')
  async reinstate(@Param('id', ParseUUIDPipe) id: string): Promise<AdminUserDto> {
    await this.admin.reinstate(id);
    return this.admin.user(id);
  }

  @Get('refunds')
  refunds(): Promise<AdminRefundDto[]> {
    return this.admin.refundsForReview();
  }

  @Post('refunds/:id/review')
  @HttpCode(204)
  reviewRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: reviewActionSchema }) body: ReviewAction,
  ): Promise<void> {
    return this.admin.reviewRefund(id, body);
  }

  @Get('payouts')
  payouts(): Promise<AdminPayoutDto[]> {
    return this.admin.payoutsForReview();
  }

  @Post('payouts/:id/review')
  @HttpCode(204)
  reviewPayout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: reviewActionSchema }) body: ReviewAction,
  ): Promise<void> {
    return this.admin.reviewPayout(id, body);
  }

  @Get('payments')
  payments(): Promise<AdminPaymentDto[]> {
    return this.admin.paymentsForReview();
  }
}
