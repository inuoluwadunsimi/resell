'use client';

import type { ListingSaleDto, SellerListingDto } from '@resell/shared';
import Link from 'next/link';
import { useState } from 'react';
import { StatusBadge } from '@/components/listings/status-badge';
import { Button, buttonClass } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatPrice, formatShortDate, formatWhen } from '@/lib/format';

export function MyListings({ initial }: { initial: SellerListingDto[] }) {
  const [listings, setListings] = useState(initial);
  const [confirm, dialog] = useConfirm(messageOf);

  function cancel(l: SellerListingDto) {
    confirm({
      title: 'Cancel this listing?',
      body: `Buyers will no longer see your ${l.event.name} tickets.`,
      confirmLabel: 'Cancel listing',
      cancelLabel: 'Keep it',
      tone: 'danger',
      action: async () => {
        const updated = await post<SellerListingDto>(`/listings/${l.id}/cancel`);
        setListings((all) => all.map((x) => (x.id === l.id ? updated : x)));
      },
    });
  }

  if (!listings.length) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-line-control p-6">
        <p className="font-semibold">You haven&apos;t listed anything yet.</p>
        <p className="text-ink-muted">
          Can&apos;t go to something? List your ticket in a few minutes.
        </p>
        <Link href="/sell" className={buttonClass({ variant: 'secondary' })}>
          Sell a ticket
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {dialog}
      {listings.map((l) => (
        <div
          key={l.id}
          className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center gap-2">
              <p className="truncate font-semibold">{l.event.name}</p>
              <StatusBadge status={l.status} />
            </div>
            <p className="text-sm text-ink-muted">
              {l.ticketCount} × {l.ticketType} ·{' '}
              {l.type === 'fixed'
                ? formatPrice(l.priceKobo)
                : l.currentBidKobo
                  ? `${formatPrice(l.currentBidKobo)} top bid (${l.bidCount} ${l.bidCount === 1 ? 'bid' : 'bids'})`
                  : `${formatPrice(l.startPriceKobo)} starting bid`}{' '}
              · {formatWhen(l.event.startsAt)}
            </p>
            {l.sale ? <SaleLine sale={l.sale} /> : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-1">
            {l.status === 'draft' ? (
              <Link
                href={`/sell?listing=${l.id}`}
                className={buttonClass({ variant: 'ghost', size: 'sm' })}
              >
                Continue
              </Link>
            ) : (
              <Link
                href={`/listings/${l.id}`}
                className={buttonClass({ variant: 'ghost', size: 'sm' })}
              >
                View
              </Link>
            )}
            {l.sale && l.sale.status !== 'awaiting_payment' ? (
              <Link
                href={`/orders/${l.sale.orderId}`}
                className={buttonClass({ variant: 'ghost', size: 'sm' })}
              >
                Sale
              </Link>
            ) : null}
            {l.status === 'draft' || (l.status === 'active' && !l.currentBidKobo) ? (
              <Button variant="danger" size="sm" onClick={() => cancel(l)}>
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
      <p className="text-sm font-semibold text-flood-text">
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
  return <p className="text-sm font-semibold text-success">{text}</p>;
}
