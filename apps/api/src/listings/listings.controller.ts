import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectDisk, serveFile, type StorageDisk } from '@nestjs/storage';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  TICKET_FILE_MAX_BYTES,
  listingInputSchema,
  type ListingInput,
  type PublicListingDto,
  type SellerListingDto,
} from '@resell/shared';
import type { Request, Response } from 'express';
import type { UserRow } from '../db/schema/index.js';
import { TICKETS_DISK } from '../storage/storage.module.js';
import { ListingsQueries, toPublicListing } from './listings.queries.js';
import { ListingsService } from './listings.service.js';

@Controller('listings')
export class ListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly queries: ListingsQueries,
    @InjectDisk(TICKETS_DISK) private readonly disk: StorageDisk,
  ) {}

  /** Public listing page. Drafts and cancelled listings are only visible to their seller. */
  @Authenticate({ optional: true })
  @Get(':id')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserRow | null,
  ): Promise<PublicListingDto | SellerListingDto> {
    const view = await this.queries.view(id);
    if (!view) throw new NotFoundException('Listing not found');
    if (user?.id === view.listing.sellerId) return (await this.queries.sellerView(id))!;
    if (!['active', 'reserved', 'sold', 'expired'].includes(view.listing.status))
      throw new NotFoundException('Listing not found');
    return toPublicListing(view);
  }

  @Throttle({ session: { limit: 30, ttl: minutes(10) } })
  @Post()
  async create(
    @CurrentUser() user: UserRow,
    @Body({ schema: listingInputSchema }) body: ListingInput,
  ): Promise<SellerListingDto> {
    const id = await this.listings.create(user.id, body);
    return (await this.queries.sellerView(id))!;
  }

  @Put(':id')
  async update(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: listingInputSchema }) body: ListingInput,
  ): Promise<SellerListingDto> {
    await this.listings.update(user.id, id, body);
    return (await this.queries.sellerView(id))!;
  }

  @Throttle({ session: { limit: 40, ttl: minutes(10) } })
  @Post(':id/tickets')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: TICKET_FILE_MAX_BYTES, files: 1, fields: 0 } }),
  )
  async uploadTicket(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<SellerListingDto> {
    if (!file?.buffer?.length) throw new BadRequestException('Attach the ticket as "file"');
    await this.listings.addTicket(user.id, id, file.buffer);
    return (await this.queries.sellerView(id))!;
  }

  @Delete(':id/tickets/:assetId')
  async removeTicket(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
  ): Promise<SellerListingDto> {
    await this.listings.removeTicket(user.id, id, assetId);
    return (await this.queries.sellerView(id))!;
  }

  /** Sellers can download their own ticket files. Buyers use /orders/:id/tickets. */
  @Get(':id/tickets/:assetId/file')
  async ticketFile(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { key } = await this.listings.ticketFileKey(user.id, id, assetId);
    return serveFile(this.disk, key, {
      req,
      res,
      filename: `ticket-${assetId}`,
      disposition: 'attachment',
    });
  }

  @Post(':id/publish')
  @HttpCode(200)
  async publish(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SellerListingDto> {
    await this.listings.publish(user.id, id);
    return (await this.queries.sellerView(id))!;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SellerListingDto> {
    await this.listings.cancel(user.id, id);
    return (await this.queries.sellerView(id))!;
  }
}

@Controller('me/listings')
export class MyListingsController {
  constructor(private readonly queries: ListingsQueries) {}

  @Get()
  list(@CurrentUser() user: UserRow): Promise<SellerListingDto[]> {
    return this.queries.forSeller(user.id);
  }
}
