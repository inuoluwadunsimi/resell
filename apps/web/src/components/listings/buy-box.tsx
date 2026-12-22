'use client';

import { computeFees, type CheckoutDto, type OrderDto } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/button';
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
      <ButtonLink
        href={`/login?next=${encodeURIComponent(`/listings/${listingId}`)}`}
        size="lg"
        block
      >
        Sign in to buy
      </ButtonLink>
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
    <div className="flex w-full flex-col gap-3">
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t-2 border-dashed border-line pt-3 text-sm">
        <dt className="text-ink-muted">Tickets</dt>
        <dd className="type-num text-right">{formatPrice(fees.price)}</dd>
        <dt className="text-ink-muted">Buyer fee</dt>
        <dd className="type-num text-right">{formatPrice(fees.buyerFee)}</dd>
        <dt className="font-semibold">Total</dt>
        <dd className="type-num text-right text-base">{formatPrice(fees.buyerTotal)}</dd>
      </dl>
      <Button
        size="lg"
        block
        onClick={() => buy('paystack')}
        loading={busy === 'paystack'}
        disabled={busy === 'wallet'}
      >
        {busy === 'paystack' ? 'Opening Paystack…' : 'Pay by card, transfer or USSD'}
      </Button>
      <Button
        variant="secondary"
        block
        onClick={() => buy('wallet')}
        loading={busy === 'wallet'}
        disabled={busy === 'paystack' || !canUseWallet}
        title={canUseWallet ? undefined : 'Not enough in your wallet'}
      >
        {busy === 'wallet' ? 'Paying…' : `Pay from wallet (${formatPrice(walletBalance)})`}
      </Button>
      <FormError message={error} />
    </div>
  );
}
