import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, index, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { kobo, timestamptz } from './columns.js';
import { users } from './users.js';

export const ledgerNormalSide = pgEnum('ledger_normal_side', ['debit', 'credit']);

/**
 * Double-entry ledger accounts. `balanceKobo` is kept in the account's normal terms
 * (a wallet is credit-normal, so a top-up raises it) and updated in the same database
 * transaction as the lines. The check stops wallets and holds from going below zero.
 */
export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** `system:<name>` or `wallet:<userId>`. */
    code: text().notNull().unique(),
    normalSide: ledgerNormalSide().notNull(),
    userId: uuid().references(() => users.id, { onDelete: 'restrict' }),
    allowNegative: boolean().notNull().default(false),
    balanceKobo: kobo().notNull().default(0),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [check('ledger_accounts_non_negative', sql`${t.allowNegative} or ${t.balanceKobo} >= 0`)],
);

export type LedgerAccountRow = typeof ledgerAccounts.$inferSelect;

/** One business event (a top-up, a sale, a refund). Posted once per idempotency key. */
export const ledgerTransactions = pgTable('ledger_transactions', {
  id: uuid().primaryKey().defaultRandom(),
  kind: text().notNull(),
  idempotencyKey: text().notNull().unique(),
  description: text().notNull(),
  createdAt: timestamptz().notNull().defaultNow(),
});

/**
 * Append-only lines: positive = debit, negative = credit. A deferred trigger
 * (migration 0005) rejects any transaction whose lines don't sum to zero, and
 * another rejects updates and deletes.
 */
export const ledgerLines = pgTable(
  'ledger_lines',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    transactionId: uuid()
      .notNull()
      .references(() => ledgerTransactions.id, { onDelete: 'restrict' }),
    accountId: uuid()
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    amountKobo: kobo().notNull(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    index('ledger_lines_account_idx').on(t.accountId, t.id),
    index('ledger_lines_transaction_idx').on(t.transactionId),
    check('ledger_lines_non_zero', sql`${t.amountKobo} <> 0`),
  ],
);
