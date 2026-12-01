import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { LedgerKind, WalletDto, WalletEntryKind } from '@resell/shared';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import {
  ledgerAccounts,
  ledgerLines,
  ledgerTransactions,
  type LedgerAccountRow,
} from '../db/schema/index.js';
import type { Database } from '../db/types.js';

/**
 * Platform accounts.
 * - paystack_balance: money sitting in our Paystack balance (asset).
 * - paystack_fees: what Paystack charged us (expense).
 * - platform_fees: our cut (revenue).
 * - escrow: buyers' money held until after the event (liability).
 * - payouts_in_transit: sent to Paystack Transfers, not yet confirmed (liability).
 * - bid_holds: bidders' money held while an auction runs (liability).
 * - refunds_in_transit: sent back through Paystack Refunds, not yet confirmed (liability).
 */
export const SYSTEM_ACCOUNTS = {
  paystack_balance: 'debit',
  paystack_fees: 'debit',
  platform_fees: 'credit',
  escrow: 'credit',
  payouts_in_transit: 'credit',
  bid_holds: 'credit',
  refunds_in_transit: 'credit',
} as const;
export type SystemAccount = keyof typeof SYSTEM_ACCOUNTS;

export type AccountRef = { system: SystemAccount } | { wallet: string };

export interface PostingLine {
  account: AccountRef;
  /** Positive = debit, negative = credit. */
  amountKobo: number;
}

export interface Posting {
  kind: LedgerKind;
  /** Posting twice with the same key is a no-op. */
  idempotencyKey: string;
  description: string;
  lines: PostingLine[];
}

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Tx;

export class InsufficientFundsError extends Error {
  constructor() {
    super('Insufficient funds');
  }
}

const codeOf = (ref: AccountRef) =>
  'system' in ref ? `system:${ref.system}` : `wallet:${ref.wallet}`;

/** Double-entry bookkeeping. Callers pass their transaction so postings commit with the business change. */
@Injectable()
export class LedgerService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Records a balanced transaction and updates account balances.
   * Returns false when the idempotency key was already posted.
   * Throws InsufficientFundsError if a non-negative account would go below zero.
   */
  async post(tx: Executor, posting: Posting): Promise<boolean> {
    const lines = posting.lines.filter((l) => l.amountKobo !== 0);
    if (!lines.length) throw new Error('A posting needs lines');
    for (const l of lines) {
      if (!Number.isSafeInteger(l.amountKobo)) throw new RangeError('Amounts must be integer kobo');
    }
    if (lines.reduce((sum, l) => sum + l.amountKobo, 0) !== 0) {
      throw new Error(`Posting ${posting.idempotencyKey} does not balance`);
    }

    const [created] = await tx
      .insert(ledgerTransactions)
      .values({
        kind: posting.kind,
        idempotencyKey: posting.idempotencyKey,
        description: posting.description,
      })
      .onConflictDoNothing({ target: ledgerTransactions.idempotencyKey })
      .returning({ id: ledgerTransactions.id });
    if (!created) return false;

    const accounts = await this.ensureAccounts(
      tx,
      lines.map((l) => l.account),
    );
    await tx.insert(ledgerLines).values(
      lines.map((l) => ({
        transactionId: created.id,
        accountId: accounts.get(codeOf(l.account))!.id,
        amountKobo: l.amountKobo,
      })),
    );

    // Net change per account, applied in a fixed order so concurrent postings can't deadlock.
    const deltas = new Map<string, number>();
    for (const l of lines) {
      const account = accounts.get(codeOf(l.account))!;
      const signed = account.normalSide === 'debit' ? l.amountKobo : -l.amountKobo;
      deltas.set(account.id, (deltas.get(account.id) ?? 0) + signed);
    }
    for (const [id, delta] of [...deltas].sort(([a], [b]) => a.localeCompare(b))) {
      try {
        await tx
          .update(ledgerAccounts)
          .set({ balanceKobo: sql`${ledgerAccounts.balanceKobo} + ${delta}` })
          .where(eq(ledgerAccounts.id, id));
      } catch (error) {
        if (constraintOf(error) === 'ledger_accounts_non_negative') {
          throw new InsufficientFundsError();
        }
        throw error;
      }
    }
    return true;
  }

  /**
   * Locks the user's wallet account until the transaction ends, so checks made on its balance
   * (e.g. how much may be withdrawn) can't race another posting. Returns the balance.
   */
  async lockWallet(tx: Tx, userId: string): Promise<number> {
    await this.ensureAccounts(tx, [{ wallet: userId }]);
    const [row] = await tx
      .select({ balance: ledgerAccounts.balanceKobo })
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.code, codeOf({ wallet: userId })))
      .for('update');
    return row!.balance;
  }

  async walletBalance(userId: string, tx: Executor = this.db): Promise<number> {
    const [row] = await tx
      .select({ balance: ledgerAccounts.balanceKobo })
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.code, codeOf({ wallet: userId })));
    return row?.balance ?? 0;
  }

  async wallet(userId: string, limit = 50): Promise<Omit<WalletDto, 'withdrawableKobo'>> {
    const [account] = await this.db
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.code, codeOf({ wallet: userId })));
    if (!account) return { balanceKobo: 0, entries: [] };
    const rows = await this.db
      .select({
        id: ledgerLines.id,
        amountKobo: ledgerLines.amountKobo,
        kind: ledgerTransactions.kind,
        description: ledgerTransactions.description,
        createdAt: ledgerLines.createdAt,
      })
      .from(ledgerLines)
      .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerLines.transactionId))
      .where(eq(ledgerLines.accountId, account.id))
      .orderBy(desc(ledgerLines.id))
      .limit(limit);
    return {
      balanceKobo: account.balanceKobo,
      entries: rows.map((r) => ({
        id: String(r.id),
        kind: r.kind as WalletEntryKind,
        // Wallets are credit-normal: a credit line adds to the balance.
        amountKobo: -r.amountKobo,
        description: r.description,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Books must balance overall, and every stored balance must equal its lines.
   * Returns a list of problems; empty means healthy.
   */
  async verifyIntegrity(): Promise<string[]> {
    const problems: string[] = [];
    const [total] = await this.db
      .select({ sum: sql<string>`coalesce(sum(${ledgerLines.amountKobo}), 0)` })
      .from(ledgerLines);
    if (Number(total?.sum) !== 0) problems.push(`ledger lines sum to ${total?.sum}, not 0`);

    const drift = await this.db.execute<{ code: string; stored: string; computed: string }>(sql`
      select a.code, a.balance_kobo as stored,
        coalesce(sum(case when a.normal_side = 'debit' then l.amount_kobo else -l.amount_kobo end), 0) as computed
      from ledger_accounts a
      left join ledger_lines l on l.account_id = a.id
      group by a.id
      having a.balance_kobo <> coalesce(sum(case when a.normal_side = 'debit' then l.amount_kobo else -l.amount_kobo end), 0)
    `);
    for (const row of drift.rows) {
      problems.push(`${row.code}: stored ${row.stored}, lines say ${row.computed}`);
    }
    return problems;
  }

  private async ensureAccounts(
    tx: Executor,
    refs: AccountRef[],
  ): Promise<Map<string, LedgerAccountRow>> {
    const unique = new Map(refs.map((r) => [codeOf(r), r]));
    await tx
      .insert(ledgerAccounts)
      .values(
        [...unique.entries()].map(([code, ref]) =>
          'system' in ref
            ? {
                code,
                normalSide: SYSTEM_ACCOUNTS[ref.system],
                // Paystack fees accumulate; the platform's asset may dip during reversals.
                allowNegative: ref.system === 'paystack_balance',
              }
            : { code, normalSide: 'credit' as const, userId: ref.wallet },
        ),
      )
      .onConflictDoNothing({ target: ledgerAccounts.code });
    const rows = await tx
      .select()
      .from(ledgerAccounts)
      .where(inArray(ledgerAccounts.code, [...unique.keys()]));
    return new Map(rows.map((r) => [r.code, r]));
  }
}

/** The violated constraint's name from a pg error, also when wrapped by Drizzle. */
export function constraintOf(error: unknown): string | undefined {
  for (let e: unknown = error; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    const name = (e as { constraint?: unknown }).constraint;
    if (typeof name === 'string') return name;
  }
  return undefined;
}
