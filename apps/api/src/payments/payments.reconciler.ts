import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/config.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { REDIS } from '../redis/redis.module.js';
import { PaymentsService } from './payments.service.js';
import { PayoutsService } from './payouts.service.js';
import { RefundsService } from './refunds.service.js';

const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/** Scheduled money checks. A Redis lock keeps each run to one API instance. */
@Injectable()
export class PaymentsReconciler {
  private readonly logger = new Logger(PaymentsReconciler.name);

  constructor(
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
    private readonly refunds: RefundsService,
    private readonly ledger: LedgerService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweepPending(): Promise<void> {
    if (this.config.get('NODE_ENV') === 'test') return;
    await this.locked('pending', 4 * 60_000, async () => {
      const { checked, settled } = await this.payments.sweepPending();
      if (checked) this.logger.log(`Pending payments: checked ${checked}, settled ${settled}`);
      const payouts = await this.payouts.sweep();
      if (payouts.checked) this.logger.log(`Open payouts: checked ${payouts.checked}`);
      const refunds = await this.refunds.sweep();
      if (refunds.checked) this.logger.log(`Open refunds: checked ${refunds.checked}`);
    });
  }

  /** 03:00 Lagos: yesterday's Paystack charges against ours, then the ledger's own books. */
  @Cron('0 3 * * *', { timeZone: 'Africa/Lagos' })
  async daily(): Promise<void> {
    if (this.config.get('NODE_ENV') === 'test') return;
    await this.locked('daily', 30 * 60_000, async () => {
      await this.runDaily();
    });
  }

  async runDaily(now = new Date()): Promise<{ problems: string[] }> {
    const to = now;
    // A two-day window overlaps the previous run, so a failed night is covered.
    const from = new Date(now.getTime() - 48 * 3_600_000);
    const problems: string[] = [];
    if (this.config.get('PAYSTACK_SECRET_KEY')) {
      const { unknown } = await this.payments.reconcileWithPaystack(from, to);
      problems.push(...unknown.map((ref) => `Paystack charge ${ref} has no payment record`));
    }
    problems.push(...(await this.ledger.verifyIntegrity()));
    if (problems.length) this.logger.error(`Daily reconciliation:\n${problems.join('\n')}`);
    else this.logger.log('Daily reconciliation: books balance');
    return { problems };
  }

  private async locked(name: string, ttlMs: number, run: () => Promise<void>): Promise<void> {
    const key = `lock:reconcile:${name}`;
    const token = randomUUID();
    if ((await this.redis.set(key, token, 'PX', ttlMs, 'NX')) !== 'OK') return;
    try {
      await run();
    } catch (error) {
      this.logger.error(
        `Reconciliation ${name} failed`,
        error instanceof Error ? error.stack : error,
      );
    } finally {
      await this.redis.eval(RELEASE, 1, key, token);
    }
  }
}
