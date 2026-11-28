import { ServiceUnavailableException } from '@nestjs/common';
import { UpstreamError } from '../common/http.js';
import type { AppConfig } from '../config/config.service.js';
import { PaystackClient } from './paystack.client.js';

function client(key: string | undefined = 'sk_test_x') {
  const values: Record<string, unknown> = {
    PAYSTACK_SECRET_KEY: key,
    PAYSTACK_BASE_URL: 'https://api.paystack.co',
  };
  return new PaystackClient({ get: (k: string) => values[k] } as unknown as AppConfig);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('PaystackClient', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pages through banks, filters inactive/duplicates, and sorts by name', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({
          status: true,
          data: [
            { name: 'Zenith Bank', code: '057', active: true, is_deleted: false, currency: 'NGN' },
            { name: 'Old Bank', code: '999', active: false, is_deleted: false, currency: 'NGN' },
          ],
          meta: { next: 'cursor-2' },
        }),
      )
      .mockResolvedValueOnce(
        json({
          status: true,
          data: [
            { name: ' Access Bank ', code: '044', active: true, is_deleted: null, currency: 'NGN' },
            {
              name: 'Zenith Bank (dup)',
              code: '057',
              active: true,
              is_deleted: false,
              currency: 'NGN',
            },
          ],
          meta: { next: null },
        }),
      );

    await expect(client().listNigerianBanks()).resolves.toEqual([
      { code: '044', name: 'Access Bank' },
      { code: '057', name: 'Zenith Bank' },
    ]);
    const [firstUrl, init] = fetchMock.mock.calls[0]!;
    expect(String(firstUrl)).toContain('/bank?country=nigeria&currency=NGN');
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_x');
    expect(String(fetchMock.mock.calls[1]![0])).toContain('next=cursor-2');
  });

  it('resolves an account name', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: true, data: { account_number: '0123456789', account_name: 'ADA LOVELACE ' } }),
    );
    await expect(client().resolveAccount('058', '0123456789')).resolves.toEqual({
      accountName: 'ADA LOVELACE',
    });
    expect(String(fetchMock.mock.calls[0]![0])).toContain(
      'account_number=0123456789&bank_code=058',
    );
  });

  it('surfaces Paystack errors as UpstreamError with the status', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: false, message: 'Could not resolve account name' }, 422),
    );
    const error = await client()
      .resolveAccount('058', '0000000000')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toMatchObject({ service: 'paystack', status: 422 });
  });

  it('creates a NUBAN transfer recipient', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: true, data: { recipient_code: 'RCP_abc' } }));
    await expect(
      client().createTransferRecipient({
        name: 'ADA LOVELACE',
        accountNumber: '0123456789',
        bankCode: '058',
      }),
    ).resolves.toEqual({ recipientCode: 'RCP_abc' });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      type: 'nuban',
      name: 'ADA LOVELACE',
      account_number: '0123456789',
      bank_code: '058',
      currency: 'NGN',
    });
  });

  it('refuses to call Paystack without a secret key (empty env var)', async () => {
    await expect(client('').listNigerianBanks()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
