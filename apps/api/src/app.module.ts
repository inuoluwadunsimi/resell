import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import type { IncomingHttpHeaders } from 'node:http';
import { AuthenticationModule } from '@nestjs/authentication';
import { ScheduleModule } from '@nestjs/schedule';
import { minutes, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AdminModule } from './admin/admin.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AuctionsModule } from './auctions/auctions.module.js';
import { TrustModule } from './trust/trust.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BankingModule } from './banking/banking.module.js';
import { AppConfigModule } from './config/config.module.js';
import { AppConfig } from './config/config.service.js';
import { DatabaseModule } from './db/database.module.js';
import { HealthModule } from './health/health.module.js';
import { ListingsModule } from './listings/listings.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { AppStorageModule } from './storage/storage.module.js';
import { RedisModule } from './redis/redis.module.js';
import { RedisThrottlerStorage } from './throttler/redis-throttler.storage.js';
import { ThrottlerStorageModule } from './throttler/throttler-storage.module.js';
import { sessionTracker } from './throttler/trackers.js';
import { UsersModule } from './users/users.module.js';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    AppStorageModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      imports: [ThrottlerStorageModule],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [
          // Per IP, on every route. Public routes tighten this with @Throttle().
          { name: 'default', ttl: minutes(1), limit: 120 },
          // Per session, for signed-in routes; routes tighten it with @Throttle({ session }).
          {
            name: 'session',
            ttl: minutes(1),
            limit: 120,
            getTracker: (req) => sessionTracker(req as { headers: IncomingHttpHeaders }),
            skipIf: (ctx) => !sessionTracker(ctx.switchToHttp().getRequest()),
          },
        ],
        storage,
      }),
      inject: [RedisThrottlerStorage],
    }),
    // Must come before any module whose routes need the user.
    AuthenticationModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        session: {
          absoluteTtl: '30d',
          idleTtl: '7d',
          trustedOrigins: config.get('CORS_ORIGINS'),
          metadata: (req: { headers: IncomingHttpHeaders; ip?: string }) => ({
            userAgent: req.headers['user-agent']?.slice(0, 256) ?? null,
            ip: req.ip ?? null,
          }),
        },
      }),
    }),
    HealthModule,
    UsersModule,
    AuthModule,
    BankingModule,
    ListingsModule,
    PaymentsModule,
    OrdersModule,
    AuctionsModule,
    TrustModule,
    NotificationsModule,
    AdminModule,
  ],
  providers: [
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
    // Root-module guard: runs before the authentication guard, so guessed cookies count too.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
