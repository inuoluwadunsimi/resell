import { and, eq, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { bankAccounts } from '../db/schema/index.js';
import type { Executor } from '../ledger/ledger.service.js';

const other = alias(bankAccounts, 'other');

/**
 * Whether two users have ever saved the same payout bank account (deleted ones included).
 * There's no ID check, so this is the cheapest strong signal that one person runs both
 * accounts: used to stop sellers bidding up, buying or rating their own listings.
 */
export async function shareBankAccount(
  db: Executor,
  userA: string,
  userB: string,
): Promise<boolean> {
  if (userA === userB) return true;
  const [row] = await db
    .select({ one: sql`1` })
    .from(bankAccounts)
    .innerJoin(
      other,
      and(
        eq(other.bankCode, bankAccounts.bankCode),
        eq(other.accountNumber, bankAccounts.accountNumber),
      ),
    )
    .where(and(eq(bankAccounts.userId, userA), eq(other.userId, userB), ne(other.userId, userA)))
    .limit(1);
  return !!row;
}
