import { resolveBankAccountSchema } from './banking.js';

describe('resolveBankAccountSchema', () => {
  it('accepts a 10-digit NUBAN and bank code', () => {
    expect(
      resolveBankAccountSchema.parse({ bankCode: '058', accountNumber: ' 0123456789 ' }),
    ).toEqual({
      bankCode: '058',
      accountNumber: '0123456789',
    });
  });

  it('rejects malformed account numbers', () => {
    for (const accountNumber of ['123456789', '01234567890', '012345678a']) {
      expect(resolveBankAccountSchema.safeParse({ bankCode: '058', accountNumber }).success).toBe(
        false,
      );
    }
  });
});
