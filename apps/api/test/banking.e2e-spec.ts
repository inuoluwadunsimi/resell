import { MAX_BANK_ACCOUNTS, bankAccountSchema } from '@resell/shared';
import request from 'supertest';
import { UpstreamError } from '../src/common/http.js';
import { PaystackClient } from '../src/paystack/paystack.client.js';
import { cookiesFrom, createTestApp, uniqueEmail, type TestApp } from './app.js';

class FakePaystack {
  calls = { banks: 0, resolve: 0, recipient: 0 };
  down = false;

  async listNigerianBanks() {
    this.calls.banks++;
    return [
      { code: '044', name: 'Access Bank' },
      { code: '058', name: 'Guaranty Trust Bank' },
    ];
  }

  async resolveAccount(_bankCode: string, accountNumber: string) {
    this.calls.resolve++;
    if (this.down) throw new UpstreamError('paystack', 503, null);
    if (accountNumber.startsWith('000'))
      throw new UpstreamError('paystack', 422, { message: 'nope' });
    return { accountName: `ADA ${accountNumber.slice(-4)}` };
  }

  async createTransferRecipient() {
    this.calls.recipient++;
    return { recipientCode: `RCP_${this.calls.recipient}` };
  }
}

describe('bank accounts', () => {
  let t: TestApp;
  const paystack = new FakePaystack();
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((b) => b.overrideProvider(PaystackClient).useValue(paystack));
  });

  afterAll(async () => {
    await t.app.close();
  });

  async function newUser(): Promise<string> {
    const destination = uniqueEmail();
    await http().post('/v1/auth/otp/request').send({ channel: 'email', destination }).expect(202);
    const code = t.senders.email.lastCodeFor(destination);
    const res = await http()
      .post('/v1/auth/otp/verify')
      .send({ channel: 'email', destination, code })
      .expect(200);
    return cookiesFrom(res.headers['set-cookie']);
  }

  let n = 0;
  const accountNumber = () => `12345${String(n++).padStart(5, '0')}`;

  it('requires a session', async () => {
    await http().get('/v1/banks').expect(401);
    await http().get('/v1/me/bank-accounts').expect(401);
  });

  it('lists banks and caches them', async () => {
    const cookie = await newUser();
    const before = paystack.calls.banks;
    await http().get('/v1/banks').set('Cookie', cookie).expect(200);
    const res = await http().get('/v1/banks').set('Cookie', cookie).expect(200);
    expect(res.body).toContainEqual({ code: '058', name: 'Guaranty Trust Bank' });
    expect(paystack.calls.banks - before).toBeLessThanOrEqual(1);
  });

  it('resolves the account name', async () => {
    const cookie = await newUser();
    const res = await http()
      .post('/v1/me/bank-accounts/resolve')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: '0123456789' })
      .expect(200);
    expect(res.body).toEqual({
      bankCode: '058',
      bankName: 'Guaranty Trust Bank',
      accountNumber: '0123456789',
      accountName: 'ADA 6789',
    });
  });

  it('maps unresolvable accounts to 422 and Paystack outages to 502', async () => {
    const cookie = await newUser();
    const bad = await http()
      .post('/v1/me/bank-accounts/resolve')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: '0000000000' })
      .expect(422);
    expect(bad.body.errorCode).toBe('bank_account_unresolved');

    paystack.down = true;
    const down = await http()
      .post('/v1/me/bank-accounts/resolve')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: '0123456789' })
      .expect(502);
    paystack.down = false;
    expect(down.body.errorCode).toBe('paystack_unavailable');
  });

  it('rejects unknown banks and malformed numbers', async () => {
    const cookie = await newUser();
    await http()
      .post('/v1/me/bank-accounts/resolve')
      .set('Cookie', cookie)
      .send({ bankCode: '999', accountNumber: '0123456789' })
      .expect(422);
    await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: '12345' })
      .expect(400);
  });

  it('adds accounts: first is default, name comes from Paystack, duplicates refused', async () => {
    const cookie = await newUser();
    const number = accountNumber();
    const first = await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', cookie)
      // A client-supplied name must be ignored.
      .send({ bankCode: '058', accountNumber: number, accountName: 'SOMEONE ELSE' })
      .expect(201);
    expect(bankAccountSchema.parse(first.body)).toMatchObject({
      accountNumber: number,
      accountName: `ADA ${number.slice(-4)}`,
      bankName: 'Guaranty Trust Bank',
      isDefault: true,
    });
    expect(first.body).not.toHaveProperty('paystackRecipientCode');

    const second = await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', cookie)
      .send({ bankCode: '044', accountNumber: accountNumber() })
      .expect(201);
    expect(second.body.isDefault).toBe(false);

    const dup = await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: number })
      .expect(409);
    expect(dup.body.errorCode).toBe('bank_account_exists');
  });

  it('keeps exactly one default under concurrent adds', async () => {
    const cookie = await newUser();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        http()
          .post('/v1/me/bank-accounts')
          .set('Cookie', cookie)
          .send({ bankCode: '058', accountNumber: accountNumber() }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    const list = await http().get('/v1/me/bank-accounts').set('Cookie', cookie).expect(200);
    expect(list.body).toHaveLength(4);
    expect(list.body.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
  });

  it(`limits users to ${MAX_BANK_ACCOUNTS} accounts`, async () => {
    const cookie = await newUser();
    for (let i = 0; i < MAX_BANK_ACCOUNTS; i++) {
      await http()
        .post('/v1/me/bank-accounts')
        .set('Cookie', cookie)
        .send({ bankCode: '058', accountNumber: accountNumber() })
        .expect(201);
    }
    const res = await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', cookie)
      .send({ bankCode: '058', accountNumber: accountNumber() })
      .expect(422);
    expect(res.body.errorCode).toBe('bank_account_limit');
  });

  it('switches the default and promotes another account when the default is removed', async () => {
    const cookie = await newUser();
    const add = async () =>
      (
        await http()
          .post('/v1/me/bank-accounts')
          .set('Cookie', cookie)
          .send({ bankCode: '058', accountNumber: accountNumber() })
          .expect(201)
      ).body as { id: string };
    const a = await add();
    const b = await add();
    const c = await add();

    await http().post(`/v1/me/bank-accounts/${c.id}/default`).set('Cookie', cookie).expect(200);
    let list = (await http().get('/v1/me/bank-accounts').set('Cookie', cookie)).body as {
      id: string;
      isDefault: boolean;
    }[];
    expect(list.find((x) => x.isDefault)?.id).toBe(c.id);
    expect(list[0]?.id).toBe(c.id); // default listed first

    await http().delete(`/v1/me/bank-accounts/${c.id}`).set('Cookie', cookie).expect(204);
    list = (await http().get('/v1/me/bank-accounts').set('Cookie', cookie)).body;
    expect(list.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect(list.find((x) => x.isDefault)?.id).toBe(b.id); // most recent remaining

    // Removed accounts can be re-added.
    await http().delete(`/v1/me/bank-accounts/${a.id}`).set('Cookie', cookie).expect(204);
    await http().delete(`/v1/me/bank-accounts/${a.id}`).set('Cookie', cookie).expect(404);
  });

  it("can't touch another user's accounts", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const { body } = await http()
      .post('/v1/me/bank-accounts')
      .set('Cookie', owner)
      .send({ bankCode: '058', accountNumber: accountNumber() })
      .expect(201);
    await http()
      .post(`/v1/me/bank-accounts/${body.id}/default`)
      .set('Cookie', intruder)
      .expect(404);
    await http().delete(`/v1/me/bank-accounts/${body.id}`).set('Cookie', intruder).expect(404);
    await http().delete('/v1/me/bank-accounts/not-a-uuid').set('Cookie', intruder).expect(400);
  });
});
