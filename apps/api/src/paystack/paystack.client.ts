import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Bank } from '@resell/shared';
import { fetchJson, UpstreamError } from '../common/http.js';
import { AppConfig } from '../config/config.service.js';

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
  meta?: { next?: string | null; page?: number; pageCount?: number };
}

/** A transaction as Paystack reports it (amounts in kobo). */
export interface PaystackTransaction {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  fees: number | null;
  channel: string | null;
  paid_at: string | null;
  gateway_response: string | null;
}

interface PaystackBank {
  name: string;
  code: string;
  active: boolean;
  is_deleted: boolean | null;
  currency: string;
}

/** A transfer as Paystack reports it (amounts in kobo). */
export interface PaystackTransfer {
  id?: number;
  reference: string;
  /** pending | received | processing | queued | otp | success | failed | reversed | abandoned | blocked | rejected */
  status: string;
  amount: number;
  transfer_code?: string;
  /** Present on verified transfers in newer API versions. */
  fee_charged?: number | null;
  reason?: string | null;
}

/** A refund as Paystack reports it (amounts in kobo). */
export interface PaystackRefund {
  id: number;
  /** Ours, when we set one at creation. */
  reference?: string | null;
  /** pending | processing | processed | failed | needs-attention */
  status: string;
  amount: number;
  currency?: string;
}

/** Thin typed client for the Paystack endpoints we use. Errors surface as UpstreamError. */
@Injectable()
export class PaystackClient {
  constructor(private readonly config: AppConfig) {}

  async listNigerianBanks(): Promise<Bank[]> {
    const banks = new Map<string, Bank>();
    let cursor: string | null | undefined;
    // Cursor pagination; cap pages defensively.
    for (let page = 0; page < 20; page++) {
      const query = new URLSearchParams({
        country: 'nigeria',
        currency: 'NGN',
        perPage: '100',
        use_cursor: 'true',
      });
      if (cursor) query.set('next', cursor);
      const res = await this.request<PaystackBank[]>(`/bank?${query}`);
      for (const bank of res.data) {
        if (bank.active && !bank.is_deleted && bank.currency === 'NGN' && !banks.has(bank.code)) {
          banks.set(bank.code, { code: bank.code, name: bank.name.trim() });
        }
      }
      cursor = res.meta?.next;
      if (!cursor) break;
    }
    return [...banks.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async resolveAccount(bankCode: string, accountNumber: string): Promise<{ accountName: string }> {
    const query = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
    const res = await this.request<{ account_number: string; account_name: string }>(
      `/bank/resolve?${query}`,
    );
    return { accountName: res.data.account_name.trim() };
  }

  async createTransferRecipient(input: {
    name: string;
    accountNumber: string;
    bankCode: string;
  }): Promise<{ recipientCode: string }> {
    const res = await this.request<{ recipient_code: string }>('/transferrecipient', {
      method: 'POST',
      body: JSON.stringify({
        type: 'nuban',
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: 'NGN',
      }),
    });
    return { recipientCode: res.data.recipient_code };
  }

  async initializeTransaction(input: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, unknown>;
  }): Promise<{ authorizationUrl: string }> {
    const res = await this.request<{ authorization_url: string }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email,
        amount: input.amountKobo,
        currency: 'NGN',
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata,
      }),
    });
    return { authorizationUrl: res.data.authorization_url };
  }

  /** Null when Paystack has no transaction with this reference (never initialized). */
  async verifyTransaction(reference: string): Promise<PaystackTransaction | null> {
    try {
      const res = await this.request<PaystackTransaction>(
        `/transaction/verify/${encodeURIComponent(reference)}`,
      );
      return res.data;
    } catch (error) {
      if (error instanceof UpstreamError && (error.status === 400 || error.status === 404)) {
        return null;
      }
      throw error;
    }
  }

  /** Successful transactions in [from, to), every page. */
  async listSuccessfulTransactions(from: Date, to: Date): Promise<PaystackTransaction[]> {
    const all: PaystackTransaction[] = [];
    for (let page = 1; page <= 100; page++) {
      const query = new URLSearchParams({
        status: 'success',
        from: from.toISOString(),
        to: to.toISOString(),
        perPage: '100',
        page: String(page),
      });
      const res = await this.request<PaystackTransaction[]>(`/transaction?${query}`);
      all.push(...res.data);
      if (!res.data.length || page >= (res.meta?.pageCount ?? 1)) break;
    }
    return all;
  }

  /** Sends money from our Paystack balance. Paystack refuses a reused reference. */
  async initiateTransfer(input: {
    amountKobo: number;
    recipientCode: string;
    reference: string;
    reason: string;
  }): Promise<PaystackTransfer> {
    const res = await this.request<PaystackTransfer>('/transfer', {
      method: 'POST',
      body: JSON.stringify({
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        reason: input.reason,
        currency: 'NGN',
      }),
    });
    return res.data;
  }

  /** Null when Paystack has no transfer with this reference. */
  async verifyTransfer(reference: string): Promise<PaystackTransfer | null> {
    try {
      const res = await this.request<PaystackTransfer>(
        `/transfer/verify/${encodeURIComponent(reference)}`,
      );
      return res.data;
    } catch (error) {
      if (error instanceof UpstreamError && (error.status === 400 || error.status === 404)) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Refunds a transaction in full. `reference` is ours and makes the call idempotent: Paystack
   * answers 409 if a refund with it already exists.
   */
  async createRefund(input: { transaction: number | string; reference: string }): Promise<{
    refund: PaystackRefund | null;
    duplicate: boolean;
  }> {
    try {
      const res = await this.request<PaystackRefund>('/refund', {
        method: 'POST',
        body: JSON.stringify({ transaction: input.transaction, reference: input.reference }),
      });
      return { refund: res.data, duplicate: false };
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 409) {
        return { refund: null, duplicate: true };
      }
      throw error;
    }
  }

  /** The refund we created with this reference, or null if Paystack has none. */
  async findRefund(reference: string): Promise<PaystackRefund | null> {
    const res = await this.request<PaystackRefund[]>(
      `/refund?${new URLSearchParams({ reference })}`,
    );
    return res.data.find((r) => r.reference === reference) ?? null;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<PaystackEnvelope<T>> {
    const key = this.config.get('PAYSTACK_SECRET_KEY');
    if (!key) throw new ServiceUnavailableException('Payments are not configured');
    return fetchJson<PaystackEnvelope<T>>(
      'paystack',
      `${this.config.get('PAYSTACK_BASE_URL')}${path}`,
      {
        ...init,
        headers: { Authorization: `Bearer ${key}`, ...init.headers },
      },
    );
  }
}
