import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { timestamptz } from './columns.js';
import { users } from './users.js';

/** Seller payout accounts. Soft-deleted so past payouts keep their reference. */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bankCode: text().notNull(),
    bankName: text().notNull(),
    accountNumber: text().notNull(),
    /** As resolved by Paystack, never as typed by the user. */
    accountName: text().notNull(),
    paystackRecipientCode: text().notNull(),
    isDefault: boolean().notNull().default(false),
    createdAt: timestamptz().notNull().defaultNow(),
    deletedAt: timestamptz(),
  },
  (t) => [
    index('bank_accounts_user_id_idx').on(t.userId),
    uniqueIndex('bank_accounts_user_account_uq')
      .on(t.userId, t.bankCode, t.accountNumber)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex('bank_accounts_one_default_uq')
      .on(t.userId)
      .where(sql`${t.isDefault} and ${t.deletedAt} is null`),
    check('bank_accounts_nuban', sql`${t.accountNumber} ~ '^[0-9]{10}$'`),
  ],
);

export type BankAccountRow = typeof bankAccounts.$inferSelect;
