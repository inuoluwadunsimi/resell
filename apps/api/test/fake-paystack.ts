import { randomInt } from 'node:crypto';
import { UpstreamError } from '../src/common/http.js';
import type {
  PaystackRefund,
  PaystackTransaction,
  PaystackTransfer,
} from '../src/paystack/paystack.client.js';

type TransferMode = 'success' | 'pending' | 'failed' | 'otp' | 'down';
type RefundMode = 'processed' | 'pending' | 'failed' | 'needs-attention' | 'down';

/** In-memory Paystack for e2e suites: checkouts, transfers and refunds. */
export class FakePaystack {
  transactions = new Map<string, PaystackTransaction>();
  transfers = new Map<string, PaystackTransfer>();
  initDown = false;
  transferMode: TransferMode = 'success';
  refunds = new Map<string, PaystackRefund & { transaction: number | string }>();
  refundMode: RefundMode = 'processed';

  reset() {
    this.transferMode = 'success';
    this.refundMode = 'processed';
    this.initDown = false;
  }

  async initializeTransaction(input: { amountKobo: number; reference: string }) {
    if (this.initDown) throw new UpstreamError('paystack', 503, null);
    this.transactions.set(input.reference, {
      id: randomInt(1, 2 ** 47),
      status: 'ongoing',
      reference: input.reference,
      amount: input.amountKobo,
      currency: 'NGN',
      fees: null,
      channel: null,
      paid_at: null,
      gateway_response: null,
    });
    return { authorizationUrl: `https://checkout.paystack.com/${input.reference}` };
  }

  async verifyTransaction(reference: string) {
    return this.transactions.get(reference) ?? null;
  }

  async listSuccessfulTransactions() {
    return [];
  }

  pay(reference: string) {
    const trx = this.transactions.get(reference)!;
    Object.assign(trx, { status: 'success', fees: 20_000, paid_at: new Date().toISOString() });
    return trx;
  }

  async initiateTransfer(input: { amountKobo: number; reference: string }) {
    if (this.transferMode === 'down') throw new UpstreamError('paystack', 0, 'timeout');
    const status = this.transferMode;
    const transfer: PaystackTransfer = {
      reference: input.reference,
      amount: input.amountKobo,
      status,
      transfer_code: `TRF_${this.transfers.size + 1}`,
      fee_charged: status === 'success' ? 2_500 : null,
    };
    this.transfers.set(input.reference, transfer);
    return { ...transfer };
  }

  async verifyTransfer(reference: string) {
    const t = this.transfers.get(reference);
    return t ? { ...t } : null;
  }

  async createRefund(input: { transaction: number | string; reference: string }) {
    if (this.refundMode === 'down') throw new UpstreamError('paystack', 0, 'timeout');
    if (this.refunds.has(input.reference)) return { refund: null, duplicate: true };
    const trx = [...this.transactions.values()].find(
      (t) => t.id === input.transaction || t.reference === input.transaction,
    );
    if (!trx || trx.status !== 'success') throw new UpstreamError('paystack', 400, 'not paid');
    const refund = {
      id: this.refunds.size + 1,
      reference: input.reference,
      status: this.refundMode,
      amount: trx.amount,
      currency: 'NGN',
      transaction: trx.id,
    };
    this.refunds.set(input.reference, refund);
    return { refund: { ...refund }, duplicate: false };
  }

  async findRefund(reference: string) {
    const r = this.refunds.get(reference);
    return r ? { ...r } : null;
  }

  /** The refund of a payment, by the payment's reference. */
  refundFor(paymentReference: string) {
    const trx = this.transactions.get(paymentReference);
    return [...this.refunds.values()].find((r) => r.transaction === trx?.id) ?? null;
  }
}
