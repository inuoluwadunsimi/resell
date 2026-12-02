import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { AppConfig } from '../config/config.service.js';
import { UpstreamError } from '../common/http.js';
import { notifications, users, type NotificationRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import type { Executor } from '../ledger/ledger.service.js';
import { renderEmail, type Message } from './messages.js';
import { NOTIFICATION_TRANSPORTS, type NotificationTransports } from './transports.js';

const MAX_ATTEMPTS = 6;
const BATCH = 50;

/**
 * Emails and SMS through an outbox. `queue` runs inside the caller's transaction; `dispatch`
 * (scheduled every few seconds, and after commit where it matters) sends what is due and
 * retries failures with backoff.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(NOTIFICATION_TRANSPORTS) private readonly transports: NotificationTransports,
    private readonly config: AppConfig,
  ) {}

  /** Queues a message to each user on every channel they can receive it on. */
  async queue(tx: Executor, userIds: string | string[], message: Message): Promise<void> {
    const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])];
    if (!ids.length) return;
    const recipients = await tx
      .select({ id: users.id, email: users.email, phone: users.phone, status: users.status })
      .from(users)
      .where(inArray(users.id, ids));
    const { text, html } = renderEmail(message, this.config.get('APP_URL'));
    const rows: (typeof notifications.$inferInsert)[] = [];
    for (const u of recipients) {
      if (u.status !== 'active') continue;
      if (u.email) {
        rows.push({
          userId: u.id,
          dedupeKey: `${message.key}:${u.id}:email`,
          kind: message.kind,
          channel: 'email',
          destination: u.email,
          subject: message.subject,
          body: text,
          html,
        });
      }
      // Phone-only users get every message by SMS; others only the ones marked for SMS.
      const smsText = message.sms ?? (u.email ? null : smsFallback(message));
      if (u.phone && smsText) {
        rows.push({
          userId: u.id,
          dedupeKey: `${message.key}:${u.id}:sms`,
          kind: message.kind,
          channel: 'sms',
          destination: u.phone,
          body: smsText,
        });
      }
    }
    if (rows.length) await tx.insert(notifications).values(rows).onConflictDoNothing();
  }

  /** Admins, for back-office alerts. */
  async admins(tx: Executor): Promise<string[]> {
    const rows = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
    return rows.map((r) => r.id);
  }

  /** Sends due notifications. Returns how many were sent. */
  async dispatch(now = new Date()): Promise<number> {
    let sent = 0;
    for (;;) {
      // Claim a batch by pushing sendAfter forward, so a second dispatcher skips it.
      const claimed = await this.db.transaction(async (tx) => {
        const due = await tx
          .select()
          .from(notifications)
          .where(and(eq(notifications.status, 'pending'), lte(notifications.sendAfter, now)))
          .orderBy(asc(notifications.sendAfter))
          .limit(BATCH)
          .for('update', { skipLocked: true });
        if (due.length) {
          await tx
            .update(notifications)
            .set({ sendAfter: sql`now() + interval '2 minutes'` })
            .where(
              inArray(
                notifications.id,
                due.map((n) => n.id),
              ),
            );
        }
        return due;
      });
      for (const n of claimed) if (await this.send(n)) sent++;
      if (claimed.length < BATCH) return sent;
    }
  }

  private async send(n: NotificationRow): Promise<boolean> {
    try {
      if (n.channel === 'email') {
        await this.transports.email({
          to: n.destination,
          subject: n.subject ?? 'Resell',
          text: n.body,
          html: n.html ?? undefined,
        });
      } else {
        await this.transports.sms(n.destination, n.body);
      }
      await this.db
        .update(notifications)
        .set({ status: 'sent', sentAt: new Date(), attempts: n.attempts + 1, lastError: null })
        .where(eq(notifications.id, n.id));
      return true;
    } catch (error) {
      const attempts = n.attempts + 1;
      const message =
        error instanceof UpstreamError
          ? `${error.service} ${error.status}: ${JSON.stringify(error.body)?.slice(0, 300)}`
          : String(error);
      // A 4xx other than rate limiting won't get better by retrying.
      const permanent =
        error instanceof UpstreamError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 429;
      const giveUp = permanent || attempts >= MAX_ATTEMPTS;
      this.logger.warn(`Notification ${n.id} (${n.kind}, ${n.channel}) failed: ${message}`);
      await this.db
        .update(notifications)
        .set({
          attempts,
          lastError: message.slice(0, 500),
          ...(giveUp
            ? { status: 'failed' as const }
            : { sendAfter: new Date(Date.now() + 2 ** attempts * 30_000) }),
        })
        .where(eq(notifications.id, n.id));
      return false;
    }
  }
}

function smsFallback(m: Message): string {
  return `Resell: ${m.subject}.`;
}
