import type { Redis } from 'ioredis';
import { RedisModule } from './redis.module.js';

function fakeRedis(status: string, quit: () => Promise<unknown>) {
  return { status, quit: vi.fn(quit), disconnect: vi.fn() } as unknown as Redis & {
    quit: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };
}

describe('RedisModule shutdown', () => {
  it('disconnects without QUIT when the connection is not ready', async () => {
    const redis = fakeRedis('reconnecting', () => new Promise(() => {}));
    await new RedisModule(redis).onApplicationShutdown();
    expect(redis.quit).not.toHaveBeenCalled();
    expect(redis.disconnect).toHaveBeenCalled();
  });

  it('sends QUIT when ready', async () => {
    const redis = fakeRedis('ready', async () => 'OK');
    await new RedisModule(redis).onApplicationShutdown();
    expect(redis.quit).toHaveBeenCalled();
  });

  it('does not hang if QUIT never resolves', async () => {
    vi.useFakeTimers();
    const redis = fakeRedis('ready', () => new Promise(() => {}));
    const done = new RedisModule(redis).onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(done).resolves.toBeUndefined();
    expect(redis.disconnect).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
