'use client';

import type { ListingSaleDto, SellerListingDto } from '@resell/shared';
import Link from 'next/link';
import { useState } from 'react';
import { StatusBadge } from '@/components/listings/status-badge';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate, formatPrice, formatShortDate } from '@/lib/format';

export function MyListings({ initial }: { initial: SellerListingDto[] }) {
  const [listings, setListings] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  async function cancel(l: SellerListingDto) {
    if (!confirm(`Cancel your ${l.event.name} listing?`)) return;
    try {
      const updated = await post<SellerListingDto>(`/listings/${l.id}/cancel`);
      setListings((all) => all.map((x) => (x.id === l.id ? updated : x)));
    } catch (err) {
      setError(messageOf(err));
    }
  }

  if (!listings.length) {
    return (
      <p className="text-sm text-zinc-600">
        You haven&apos;t listed anything yet.{' '}
        <Link href="/sell" className="font-medium underline underline-offset-4">
          Sell a ticket
        </Link>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FormError message={error} />
      {listings.map((l) => (
        <div
          key={l.id}
          className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate font-medium">{l.event.name}</p>
              <StatusBadge status={l.status} />
            </div>
            <p className="text-sm text-zinc-600">
              {l.ticketCount} × {l.ticketType} ·{' '}
              {l.type === 'fixed'
                ? formatPrice(l.priceKobo)
                : l.currentBidKobo
                  ? `${formatPrice(l.currentBidKobo)} top bid (${l.bidCount} ${l.bidCount === 1 ? 'bid' : 'bids'})`
                  : `${formatPrice(l.startPriceKobo)} starting bid`}{' '}
              · {formatEventDate(l.event.startsAt)}
            </p>
            {l.sale ? <SaleLine sale={l.sale} /> : null}
          </div>
          <div className="flex shrink-0 gap-1">
            {l.status === 'draft' ? (
              <Link
                href={`/sell?listing=${l.id}`}
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-zinc-100"
              >
                Continue
              </Link>
            ) : (
              <Link
                href={`/listings/${l.id}`}
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-zinc-100"
              >
                View
              </Link>
            )}
            {l.sale && l.sale.status !== 'awaiting_payment' ? (
              <Link
                href={`/orders/${l.sale.orderId}`}
                className="rounded-lg px-3 py-2 text-sm font-medium hover:bg-zinc-100"
              >
                Sale
              </Link>
            ) : null}
            {l.status === 'draft' || (l.status === 'active' && !l.currentBidKobo) ? (
              <Button variant="danger" className="h-9" onClick={() => cancel(l)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function SaleLine({ sale }: { sale: ListingSaleDto }) {
  if (sale.disputed || sale.status === 'refunded') {
    return (
      <p className="text-sm font-medium text-amber-800">
        {sale.status === 'refunded'
          ? 'Refunded to the buyer after a dispute'
          : 'The buyer reported a problem · payout on hold'}
      </p>
    );
  }
  const text =
    sale.status === 'awaiting_payment'
      ? 'A buyer is paying now'
      : sale.status === 'completed'
        ? `Paid out ${formatPrice(sale.sellerPayoutKobo)}`
        : `Sold · you get ${formatPrice(sale.sellerPayoutKobo)}${sale.releaseAt ? ` after ${formatShortDate(sale.releaseAt)}` : ''}`;
  return <p className="text-sm font-medium text-sky-800">{text}</p>;
}
