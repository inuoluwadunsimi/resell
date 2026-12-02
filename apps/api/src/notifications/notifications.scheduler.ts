import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppConfig } from '../config/config.service.js';
import { NotificationsService } from './notifications.service.js';

/** Sends queued notifications. Safe on several instances: batches are claimed with SKIP LOCKED. */
@Injectable()
export class NotificationsScheduler {
  private readonly logger = new Logger(NotificationsScheduler.name);
  private running = false;

  constructor(
    private readonly notifications: NotificationsService,
    private readonly config: AppConfig,
  ) {}

  @Cron(CronExpression.EVERY_10_SECONDS)
  async dispatch(): Promise<void> {
    if (this.config.get('NODE_ENV') === 'test' || this.running) return;
    this.running = true;
    try {
      await this.notifications.dispatch();
    } catch (error) {
      this.logger.error(
        'Dispatching notifications failed',
        error instanceof Error ? error.stack : error,
      );
    } finally {
      this.running = false;
    }
  }
}
