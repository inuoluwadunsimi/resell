import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  MAX_BANK_ACCOUNTS,
  type BankAccountDto,
  type ResolveBankAccount,
  type ResolvedBankAccount,
} from '@resell/shared';
import { and, count, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { bankAccounts, payouts, users, type BankAccountRow } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { PaystackClient } from '../paystack/paystack.client.js';
import { BanksService } from './banks.service.js';
import { mapPaystackError, mapResolveError } from './paystack-errors.js';

export function toBankAccountDto(row: BankAccountRow): BankAccountDto {
  return {
    id: row.id,
    bankCode: row.bankCode,
    bankName: row.bankName,
    accountNumber: row.accountNumber,
    accountName: row.accountName,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
  };
}

const active = (userId: string) =>
  and(eq(bankAccounts.userId, userId), isNull(bankAccounts.deletedAt));

@Injectable()
export class BankAccountsService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly banks: BanksService,
    private readonly paystack: PaystackClient,
  ) {}

  async list(userId: string): Promise<BankAccountDto[]> {
    const rows = await this.db
      .select()
      .from(bankAccounts)
      .where(active(userId))
      .orderBy(desc(bankAccounts.isDefault), desc(bankAccounts.createdAt));
    return rows.map(toBankAccountDto);
  }

  /** Looks up the account holder's name so the user can confirm before saving. */
  async resolve({ bankCode, accountNumber }: ResolveBankAccount): Promise<ResolvedBankAccount> {
    const bank = await this.banks.find(bankCode);
    if (!bank)
      throw new UnprocessableEntityException({
        message: 'Unknown bank',
        errorCode: 'bank_unknown',
      });
    const { accountName } = await this.paystack
      .resolveAccount(bankCode, accountNumber)
      .catch(mapResolveError);
    return { bankCode, bankName: bank.name, accountNumber, accountName };
  }

  async add(userId: string, input: ResolveBankAccount): Promise<BankAccountDto> {
    await this.assertCanAdd(userId, input);
    // Re-resolve server-side: the stored name always comes from Paystack, never the client.
    const resolved = await this.resolve(input);
    const { recipientCode } = await this.paystack
      .createTransferRecipient({
        name: resolved.accountName,
        accountNumber: resolved.accountNumber,
        bankCode: resolved.bankCode,
      })
      .catch(mapPaystackError);

    return this.db.transaction(async (tx) => {
      // Serialise account changes per user so the limit and the single default hold under races.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [existing] = await tx.select({ n: count() }).from(bankAccounts).where(active(userId));
      const activeCount = existing?.n ?? 0;
      if (activeCount >= MAX_BANK_ACCOUNTS) throw this.limitReached();

      const [row] = await tx
        .insert(bankAccounts)
        .values({
          userId,
          bankCode: resolved.bankCode,
          bankName: resolved.bankName,
          accountNumber: resolved.accountNumber,
          accountName: resolved.accountName,
          paystackRecipientCode: recipientCode,
          isDefault: activeCount === 0,
        })
        .onConflictDoNothing()
        .returning();
      if (!row) throw this.duplicate();
      return toBankAccountDto(row);
    });
  }

  async setDefault(userId: string, id: string): Promise<BankAccountDto> {
    return this.db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [target] = await tx
        .select()
        .from(bankAccounts)
        .where(and(active(userId), eq(bankAccounts.id, id)));
      if (!target) throw new NotFoundException('Bank account not found');
      await tx
        .update(bankAccounts)
        .set({ isDefault: false })
        .where(and(active(userId), eq(bankAccounts.isDefault, true)));
      const [updated] = await tx
        .update(bankAccounts)
        .set({ isDefault: true })
        .where(eq(bankAccounts.id, id))
        .returning();
      return toBankAccountDto(updated!);
    });
  }

  /** Soft-deletes; if it was the default, the most recent remaining account becomes default. */
  async remove(userId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [target] = await tx
        .select({ isDefault: bankAccounts.isDefault })
        .from(bankAccounts)
        .where(and(active(userId), eq(bankAccounts.id, id)));
      if (!target) throw new NotFoundException('Bank account not found');
      const [inFlight] = await tx
        .select({ id: payouts.id })
        .from(payouts)
        .where(
          and(eq(payouts.bankAccountId, id), inArray(payouts.status, ['pending', 'processing'])),
        )
        .limit(1);
      if (inFlight) {
        throw new UnprocessableEntityException({
          message: 'A payout to this account is on its way. Remove it once it arrives.',
          errorCode: 'bank_account_payout_in_flight',
        });
      }
      await tx
        .update(bankAccounts)
        .set({ deletedAt: new Date(), isDefault: false })
        .where(eq(bankAccounts.id, id));

      if (target.isDefault) {
        const [next] = await tx
          .select({ id: bankAccounts.id })
          .from(bankAccounts)
          .where(and(active(userId), ne(bankAccounts.id, id)))
          .orderBy(desc(bankAccounts.createdAt))
          .limit(1);
        if (next)
          await tx
            .update(bankAccounts)
            .set({ isDefault: true })
            .where(eq(bankAccounts.id, next.id));
      }
    });
  }

  /** Cheap pre-checks before calling Paystack; re-checked inside the transaction. */
  private async assertCanAdd(
    userId: string,
    { bankCode, accountNumber }: ResolveBankAccount,
  ): Promise<void> {
    const rows = await this.db
      .select({ bankCode: bankAccounts.bankCode, accountNumber: bankAccounts.accountNumber })
      .from(bankAccounts)
      .where(active(userId));
    if (rows.length >= MAX_BANK_ACCOUNTS) throw this.limitReached();
    if (rows.some((r) => r.bankCode === bankCode && r.accountNumber === accountNumber))
      throw this.duplicate();
  }

  private limitReached() {
    return new UnprocessableEntityException({
      message: `You can save up to ${MAX_BANK_ACCOUNTS} bank accounts`,
      errorCode: 'bank_account_limit',
    });
  }

  private duplicate() {
    return new ConflictException({
      message: 'This bank account is already saved',
      errorCode: 'bank_account_exists',
    });
  }
}
