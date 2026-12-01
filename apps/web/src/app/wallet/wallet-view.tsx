'use client';

import {
  MAX_TOPUP_KOBO,
  MIN_TOPUP_KOBO,
  topUpSchema,
  type CheckoutDto,
  type WalletDto,
} from '@resell/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatPrice, formatShortDate } from '@/lib/format';

const QUICK_AMOUNTS = [500_000, 1_000_000, 2_500_000, 5_000_000];

export function WalletView({ wallet }: { wallet: WalletDto }) {
  const [naira, setNaira] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amount = Number(naira.replace(/[,\s₦]/g, ''));
    const parsed = topUpSchema.safeParse({
      amountKobo: Number.isFinite(amount) ? Math.round(amount * 100) : NaN,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter an amount');
      return;
    }
    setBusy(true);
    try {
      const { authorizationUrl } = await post<CheckoutDto>('/wallet/top-ups', parsed.data);
      // Paystack's checkout; it sends the customer back to /wallet/callback.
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
