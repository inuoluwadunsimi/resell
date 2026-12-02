import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { RateOrder, SellerProfileDto } from '@resell/shared';
import { desc, eq, sql } from 'drizzle-orm';
import { shareBankAccount } from '../banking/linked-accounts.js';
import { events, orders, ratings, users, type UserRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { constraintOf } from '../ledger/ledger.service.js';
import { sellerStatsColumns } from '../listings/listings.queries.js';
import { canRate } from '../orders/orders.queries.js';

const REVIEWS_SHOWN = 20;

@Injectable()
export class RatingsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async rate(buyer: UserRow, orderId: string, input: RateOrder): Promise<void> {
    const [row] = await this.db
      .select({ order: orders, event: events })
      .from(orders)
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(orders.id, orderId));
    if (!row || row.order.buyerId !== buyer.id) throw new NotFoundException('Order not found');
    if (!canRate(row.order, row.event, null)) {
      throw new UnprocessableEntityException({
        message: 'You can rate the seller once the event has started',
        errorCode: 'rating_not_open',
      });
    }
    if (await shareBankAccount(this.db, buyer.id, row.order.sellerId)) {
      throw new UnprocessableEntityException({
        message: "You can't rate this seller: your account is linked to theirs",
        errorCode: 'linked_account',
      });
    }
    try {
      await this.db.insert(ratings).values({
        orderId,
        raterId: buyer.id,
        sellerId: row.order.sellerId,
        score: input.score,
        comment: input.comment?.trim() || null,
      });
    } catch (error) {
      if (constraintOf(error) === 'ratings_order_uq') {
        throw new ConflictException({
          message: "You've already rated this order",
          errorCode: 'already_rated',
        });
      }
      throw error;
    }
  }

  async sellerProfile(sellerId: string): Promise<SellerProfileDto> {
    const [row] = await this.db
      .select({
        user: users,
        // Qualified: a single-table select would render a bare "id", which the subqueries
        // would read as their own table's id.
        ...sellerStatsColumns(sql`${users}."id"`),
      })
      .from(users)
      .where(eq(users.id, sellerId));
    if (!row || row.user.status !== 'active') throw new NotFoundException('Seller not found');
    const reviews = await this.db
      .select({
        score: ratings.score,
        comment: ratings.comment,
        createdAt: ratings.createdAt,
        eventName: events.name,
      })
      .from(ratings)
      .innerJoin(orders, eq(orders.id, ratings.orderId))
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(ratings.sellerId, sellerId))
      .orderBy(desc(ratings.createdAt))
      .limit(REVIEWS_SHOWN);
    return {
      id: row.user.id,
      displayName: row.user.displayName?.trim() || 'Resell seller',
      memberSince: row.user.createdAt.toISOString(),
      stats: {
        rating: row.sellerRating,
        ratingCount: row.sellerRatingCount,
        salesCount: row.sellerSales,
      },
      reviews: reviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    };
  }
}
