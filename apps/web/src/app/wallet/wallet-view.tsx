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
      <section className="rounded-xl bg-zinc-900 p-6 text-white">
        <p className="text-sm text-zinc-300">Balance</p>
        <p className="mt-1 text-3xl font-bold tracking-tight">{formatPrice(wallet.balanceKobo)}</p>
        {wallet.withdrawableKobo < wallet.balanceKobo ? (
          <p className="mt-1 text-sm text-zinc-300">
            {formatPrice(wallet.withdrawableKobo)} can be withdrawn now. Top-ups can be spent
            straight away and withdrawn after {TOPUP_WITHDRAWAL_HOLD_DAYS} days.
          </p>
        ) : null}
      </section>

      <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
        <h2 className="text-lg font-semibold">Top up</h2>
        <div className="flex flex-wrap gap-2">
          {QUICK_AMOUNTS.map((kobo) => (
            <button
              key={kobo}
              type="button"
              onClick={() => setNaira(String(kobo / 100))}
              className="rounded-full border border-zinc-300 px-3 py-1 text-sm hover:border-zinc-900"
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
              <Button type="submit" disabled={busy || !naira.trim()} className="shrink-0">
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
          <h2 className="text-lg font-semibold">Transfers to your bank</h2>
          <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {payouts.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {p.reason === 'sale' ? 'Sale payout' : 'Withdrawal'} to {p.bankName} ••
                    {p.accountNumberLast4}
                  </p>
                  <p className="text-zinc-500">
                    {formatShortDate(p.createdAt)} · {payoutStatus[p.status]}
                  </p>
                </div>
                <span className="font-medium">{formatPrice(p.amountKobo)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">History</h2>
        {wallet.entries.length ? (
          <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {wallet.entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{entry.description}</p>
                  <p className="text-zinc-500">{formatShortDate(entry.createdAt)}</p>
                </div>
                <span
                  className={entry.amountKobo > 0 ? 'font-medium text-emerald-700' : 'font-medium'}
                >
                  {entry.amountKobo > 0 ? '+' : '−'}
                  {formatPrice(Math.abs(entry.amountKobo))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-600">No activity yet.</p>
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
      <h2 className="text-lg font-semibold">Withdraw</h2>
      <Field
        label="Amount (₦)"
        hint={
          <>
            Up to {formatPrice(max)}, to your default{' '}
            <Link href="/account" className="underline underline-offset-2">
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
            <Button type="submit" disabled={busy || !naira.trim()} className="shrink-0">
              {busy ? 'Sending…' : 'Withdraw'}
            </Button>
          </div>
        )}
      </Field>
      <FormError message={error} />
    </form>
  );
}
