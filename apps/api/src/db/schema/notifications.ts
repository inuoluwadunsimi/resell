import { sql } from 'drizzle-orm';
import { index, integer, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { timestamptz } from './columns.js';
import { users } from './users.js';

export const notificationChannel = pgEnum('notification_channel', ['email', 'sms']);
export const notificationStatus = pgEnum('notification_status', ['pending', 'sent', 'failed']);

/**
 * Outbox for emails and SMS. Rows are written in the same transaction as the change they
 * announce, then sent by the dispatcher, so a provider outage never breaks a payment and a
 * rolled-back change never sends anything.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Unique per message and channel: queueing the same message twice is a no-op. */
    dedupeKey: text().notNull().unique(),
    kind: text().notNull(),
    channel: notificationChannel().notNull(),
    destination: text().notNull(),
    subject: text(),
    body: text().notNull(),
    html: text(),
    status: notificationStatus().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    sendAfter: timestamptz().notNull().defaultNow(),
    lastError: text(),
    sentAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    index('notifications_due_idx')
      .on(t.sendAfter)
      .where(sql`${t.status} = 'pending'`),
    index('notifications_user_idx').on(t.userId, t.createdAt),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;
