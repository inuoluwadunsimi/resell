import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig } from '../config/config.service.js';

export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new Redis(config.get('REDIS_URL'), {
          // Required by BullMQ for blocking connections; harmless elsewhere.
          maxRetriesPerRequest: null,
          lazyConnect: false,
        }),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    // QUIT is only answered by a live connection; while Redis is unreachable
    // it would wait forever and block process exit, so drop the socket instead.
    if (this.redis.status !== 'ready') {
      this.redis.disconnect();
      return;
    }
    await Promise.race([
      this.redis.quit(),
      new Promise((resolve) => setTimeout(resolve, 2_000).unref()),
    ]).catch(() => undefined);
    this.redis.disconnect();
  }
}
