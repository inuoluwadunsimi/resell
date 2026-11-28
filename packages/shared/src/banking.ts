import { z } from 'zod';

export const MAX_BANK_ACCOUNTS = 5;

export const bankSchema = z.object({ code: z.string(), name: z.string() });
export type Bank = z.infer<typeof bankSchema>;

const bankCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z]{2,10}$/, 'Select a bank');

/** Nigerian NUBAN account numbers are exactly 10 digits. */
const accountNumberSchema = z
  .string()
  .trim()
  .regex(/^\d{10}$/, 'Account number must be 10 digits');

export const resolveBankAccountSchema = z.object({
  bankCode: bankCodeSchema,
  accountNumber: accountNumberSchema,
});
export type ResolveBankAccount = z.infer<typeof resolveBankAccountSchema>;

export const resolvedBankAccountSchema = z.object({
  accountNumber: z.string(),
  accountName: z.string(),
  bankCode: z.string(),
  bankName: z.string(),
});
export type ResolvedBankAccount = z.infer<typeof resolvedBankAccountSchema>;

export const addBankAccountSchema = resolveBankAccountSchema;
export type AddBankAccount = ResolveBankAccount;

export const bankAccountSchema = z.object({
  id: z.string(),
  bankCode: z.string(),
  bankName: z.string(),
  accountNumber: z.string(),
  accountName: z.string(),
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type BankAccountDto = z.infer<typeof bankAccountSchema>;
