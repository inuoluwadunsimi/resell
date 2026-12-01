import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/config.service.js';
import { REDIS } from '../redis/redis.module.js';
import { OrdersService } from './orders.service.js';

const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/** Expires unpaid orders and releases escrow after events. One instance at a time. */
@Injectable()
export class OrdersScheduler {
  private readonly logger = new Logger(OrdersScheduler.name);

  constructor(
    private readonly orders: OrdersService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async expire(): Promise<void> {
    await this.locked('expire', 55_000, async () => {
      const n = await this.orders.expireUnpaid();
      if (n) this.logger.log(`Expired ${n} unpaid order(s)`);
    });
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async release(): Promise<void> {
    await this.locked('release', 9 * 60_000, async () => {
      const n = await this.orders.releaseDue();
      if (n) this.logger.log(`Released escrow for ${n} order(s)`);
    });
  }

  private async locked(name: string, ttlMs: number, run: () => Promise<void>): Promise<void> {
    if (this.config.get('NODE_ENV') === 'test') return;
    const key = `lock:orders:${name}`;
    const token = randomUUID();
    if ((await this.redis.set(key, token, 'PX', ttlMs, 'NX')) !== 'OK') return;
    try {
      await run();
    } catch (error) {
      this.logger.error(`Orders job ${name} failed`, error instanceof Error ? error.stack : error);
    } finally {
      await this.redis.eval(RELEASE, 1, key, token);
    }
  }
}
