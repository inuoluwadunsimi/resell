import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/config.service.js';
import { REDIS } from '../redis/redis.module.js';
import { AuctionsService } from './auctions.service.js';

const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/** Closes ended auctions and lapses unfinished bid payments. One instance at a time. */
@Injectable()
export class AuctionsScheduler {
  private readonly logger = new Logger(AuctionsScheduler.name);

  constructor(
    private readonly auctions: AuctionsService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    await this.locked('tick', 55_000, async () => {
      const closed = await this.auctions.closeDue();
      if (closed) this.logger.log(`Closed ${closed} auction(s)`);
      const lapsed = await this.auctions.expirePendingFundings();
      if (lapsed) this.logger.log(`Lapsed ${lapsed} unfinished bid payment(s)`);
    });
  }

  private async locked(name: string, ttlMs: number, run: () => Promise<void>): Promise<void> {
    if (this.config.get('NODE_ENV') === 'test') return;
    const key = `lock:auctions:${name}`;
    const token = randomUUID();
    if ((await this.redis.set(key, token, 'PX', ttlMs, 'NX')) !== 'OK') return;
    try {
      await run();
    } catch (error) {
      this.logger.error(
        `Auctions job ${name} failed`,
        error instanceof Error ? error.stack : error,
      );
    } finally {
      await this.redis.eval(RELEASE, 1, key, token);
    }
  }
}
