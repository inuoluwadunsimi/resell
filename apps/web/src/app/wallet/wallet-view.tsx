'use client';

import {
  MAX_TOPUP_KOBO,
  MIN_TOPUP_KOBO,
  TOPUP_WITHDRAWAL_HOLD_DAYS,
  topUpSchema,
  withdrawSchema,
  type CheckoutDto,
  type PayoutDto,
  type WalletDto,
} from '@resell/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatPrice, formatShortDate } from '@/lib/format';

const QUICK_AMOUNTS = [500_000, 1_000_000, 2_500_000, 5_000_000];

const toKobo = (naira: string) => {
  const amount = Number(naira.replace(/[,\s₦]/g, ''));
  return Number.isFinite(amount) && naira.trim() ? Math.round(amount * 100) : NaN;
};

const payoutStatus: Record<PayoutDto['status'], string> = {
  pending: 'Sending',
  processing: 'Sending',
  succeeded: 'Sent',
  failed: 'Failed, returned to wallet',
  reversed: 'Reversed, returned to wallet',
  needs_review: 'Delayed, we’re on it',
};

export function WalletView({ wallet, payouts }: { wallet: WalletDto; payouts: PayoutDto[] }) {
  const [naira, setNaira] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = topUpSchema.safeParse({ amountKobo: toKobo(naira) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter an amount');
      return;
    }
    setBusy(true);
    try {
      const { authorizationUrl } = await post<CheckoutDto>('/wallet/top-ups', parsed.data);
      // Paystack's checkout; it sends the customer back to /payments/callback.
      window.location.assign(authorizationUrl);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="relative overflow-hidden rounded-xl bg-pulse p-6 text-on-pulse">
        <p className="text-xs leading-4 font-semibold tracking-[0.08em] uppercase">Balance</p>
        <p className="type-num mt-2 text-[40px] leading-none tracking-[-0.02em]">
          {formatPrice(wallet.balanceKobo)}
        </p>
        {wallet.withdrawableKobo < wallet.balanceKobo ? (
          <p className="mt-3 max-w-[52ch] text-sm">
            {formatPrice(wallet.withdrawableKobo)} can be withdrawn now. Top-ups can be spent
            straight away and withdrawn after {TOPUP_WITHDRAWAL_HOLD_DAYS} days.
          </p>
        ) : null}
      </section>

      <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
        <h2 className="type-display-sm">Top up</h2>
        <div className="flex flex-wrap gap-2">
          {QUICK_AMOUNTS.map((kobo) => (
            <button
              key={kobo}
              type="button"
              onClick={() => setNaira(String(kobo / 100))}
              className="type-num h-9 rounded-full border border-line-control px-3.5 text-sm hover:bg-surface-raised"
            >
              {formatPrice(kobo)}
            </button>
          ))}
        </div>
        <Field
          label="Amount (₦)"
          hint={`${formatPrice(MIN_TOPUP_KOBO)} to ${formatPrice(MAX_TOPUP_KOBO)}. You pay on Paystack by card, transfer or USSD.`}
        >
          {(id) => (
            <div className="flex gap-2">
              <Input
                id={id}
                inputMode="decimal"
                value={naira}
                onChange={(e) => setNaira(e.target.value)}
                placeholder="10,000"
              />
              <Button type="submit" loading={busy} disabled={!naira.trim()} className="shrink-0">
                {busy ? 'Opening Paystack…' : 'Continue'}
              </Button>
            </div>
          )}
        </Field>
        <FormError message={error} />
      </form>

      {wallet.withdrawableKobo > 0 ? <WithdrawForm max={wallet.withdrawableKobo} /> : null}

      {payouts.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="type-display-sm">Transfers to your bank</h2>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {payouts.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {p.reason === 'sale' ? 'Sale payout' : 'Withdrawal'} to {p.bankName} ••
                    {p.accountNumberLast4}
                  </p>
                  <p className="text-ink-muted">
                    {formatShortDate(p.createdAt)} · {payoutStatus[p.status]}
                  </p>
                </div>
                <span className="type-num">{formatPrice(p.amountKobo)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="type-display-sm">History</h2>
        {wallet.entries.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {wallet.entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{entry.description}</p>
                  <p className="text-ink-muted">{formatShortDate(entry.createdAt)}</p>
                </div>
                <span className={entry.amountKobo > 0 ? 'type-num text-success' : 'type-num'}>
                  {entry.amountKobo > 0 ? '+' : '−'}
                  {formatPrice(Math.abs(entry.amountKobo))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">No activity yet.</p>
        )}
      </section>
    </div>
  );
}

function WithdrawForm({ max }: { max: number }) {
  const router = useRouter();
  const [naira, setNaira] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = withdrawSchema.safeParse({ amountKobo: toKobo(naira) });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter an amount');
      return;
    }
    setBusy(true);
    try {
      await post<PayoutDto>('/wallet/withdrawals', parsed.data);
      setNaira('');
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      <h2 className="type-display-sm">Withdraw</h2>
      <Field
        label="Amount (₦)"
        hint={
          <>
            Up to {formatPrice(max)}, to your default{' '}
            <Link href="/account" className="link">
              payout account
            </Link>
            .
          </>
        }
      >
        {(id) => (
          <div className="flex gap-2">
            <Input
              id={id}
              inputMode="decimal"
              value={naira}
              onChange={(e) => setNaira(e.target.value)}
              placeholder={String(max / 100)}
            />
            <Button
              type="button"
              variant="secondary"
              className="shrink-0"
              onClick={() => setNaira(String(max / 100))}
            >
              All
            </Button>
            <Button type="submit" loading={busy} disabled={!naira.trim()} className="shrink-0">
              {busy ? 'Sending…' : 'Withdraw'}
            </Button>
          </div>
        )}
      </Field>
      <FormError message={error} />
    </form>
  );
}
