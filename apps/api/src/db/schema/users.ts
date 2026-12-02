import { sql } from 'drizzle-orm';
import { check, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { citext, timestamptz } from './columns.js';

export const userRole = pgEnum('user_role', ['user', 'admin']);
export const userStatus = pgEnum('user_status', ['active', 'suspended']);

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    email: citext().unique(),
    emailVerifiedAt: timestamptz(),
    /** E.164, e.g. +2348031234567 */
    phone: text().unique(),
    phoneVerifiedAt: timestamptz(),
    displayName: text(),
    role: userRole().notNull().default('user'),
    status: userStatus().notNull().default('active'),
    suspendedAt: timestamptz(),
    /** Shown to admins only. */
    suspendedReason: text(),
    createdAt: timestamptz().notNull().defaultNow(),
    updatedAt: timestamptz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [check('users_contact_present', sql`${t.email} is not null or ${t.phone} is not null`)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
