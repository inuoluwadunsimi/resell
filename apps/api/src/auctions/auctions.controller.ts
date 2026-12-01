import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  placeBidSchema,
  type AuctionDto,
  type BidResultDto,
  type MyBidListItemDto,
  type PlaceBid,
} from '@resell/shared';
import type { UserRow } from '../db/schema/index.js';
import { AuctionsQueries } from './auctions.queries.js';
import { AuctionsService } from './auctions.service.js';

@Controller()
export class AuctionsController {
  constructor(
    private readonly auctions: AuctionsService,
    private readonly queries: AuctionsQueries,
  ) {}

  /** Public auction state; includes the viewer's own bid when signed in. Polled by the page. */
  @Authenticate({ optional: true })
  @Get('listings/:id/auction')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: UserRow | null,
  ): Promise<AuctionDto> {
    return this.queries.auction(id, user?.id ?? null);
  }

  /**
   * Place or raise a bid. Only the difference from what's already held is charged. With
   * `paystack`, send the browser to `checkout.authorizationUrl`; the bid counts once paid.
   */
  @Throttle({ session: { limit: 30, ttl: minutes(10) } })
  @Post('listings/:id/bids')
  async bid(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: placeBidSchema }) body: PlaceBid,
  ): Promise<BidResultDto> {
    const { checkout } = await this.auctions.placeBid(user, id, body);
    return { checkout, auction: await this.queries.auction(id, user.id) };
  }

  /** An outbid bidder takes their money back. */
  @Throttle({ session: { limit: 10, ttl: minutes(10) } })
  @Post('listings/:id/bids/withdraw')
  @HttpCode(200)
  async withdraw(
    @CurrentUser() user: UserRow,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<AuctionDto> {
    await this.auctions.withdraw(user.id, id);
    return this.queries.auction(id, user.id);
  }

  @Get('me/bids')
  mine(@CurrentUser() user: UserRow): Promise<MyBidListItemDto[]> {
    return this.queries.myBids(user.id);
  }
}
