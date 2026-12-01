'use client';

import { computeFees, type CheckoutDto, type OrderDto } from '@resell/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatPrice } from '@/lib/format';

/**
 * Checkout for a fixed-price listing. `walletBalance` is null when signed out.
 * The API computes the final amounts; these are for display.
 */
export function BuyBox({
  listingId,
  priceKobo,
  walletBalance,
}: {
  listingId: string;
  priceKobo: number;
  walletBalance: number | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<'wallet' | 'paystack' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fees = computeFees(priceKobo);

  if (walletBalance === null) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(`/listings/${listingId}`)}`}
        className="inline-flex h-11 items-center justify-center rounded-lg bg-zinc-900 px-6 text-sm font-medium text-white"
      >
        Sign in to buy
      </Link>
    );
  }

  async function buy(method: 'wallet' | 'paystack') {
    setBusy(method);
    setError(null);
    try {
      const { order, checkout } = await post<{ order: OrderDto; checkout: CheckoutDto | null }>(
        `/listings/${listingId}/orders`,
        { method },
      );
      if (checkout) window.location.assign(checkout.authorizationUrl);
      else router.push(`/orders/${order.id}`);
    } catch (err) {
      setError(messageOf(err));
      setBusy(null);
    }
  }

  const canUseWallet = walletBalance >= fees.buyerTotal;
  return (
    <div className="flex w-full flex-col gap-2 sm:w-72">
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
        <dt className="text-zinc-500">Tickets</dt>
        <dd className="text-right">{formatPrice(fees.price)}</dd>
        <dt className="text-zinc-500">Buyer fee</dt>
        <dd className="text-right">{formatPrice(fees.buyerFee)}</dd>
        <dt className="font-medium">Total</dt>
        <dd className="text-right font-semibold">{formatPrice(fees.buyerTotal)}</dd>
      </dl>
      <Button onClick={() => buy('paystack')} disabled={busy !== null}>
        {busy === 'paystack' ? 'Opening Paystack…' : 'Pay by card, transfer or USSD'}
      </Button>
      <Button
        variant="secondary"
        onClick={() => buy('wallet')}
        disabled={busy !== null || !canUseWallet}
        title={canUseWallet ? undefined : 'Not enough in your wallet'}
      >
        {busy === 'wallet' ? 'Paying…' : `Pay from wallet (${formatPrice(walletBalance)})`}
      </Button>
      <FormError message={error} />
    </div>
  );
}
