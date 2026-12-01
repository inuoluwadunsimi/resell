import type { MyBidListItemDto } from '@resell/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { formatEventDate, formatPrice } from '@/lib/format';

export const metadata: Metadata = { title: 'My bids' };

function describe({ myBid, listing }: MyBidListItemDto): { text: string; tone: string } {
  switch (myBid.status) {
    case 'won':
      return { text: 'Won', tone: 'text-emerald-700' };
    case 'lost':
      return { text: 'Not won · money returned', tone: 'text-zinc-500' };
    case 'withdrawn':
      return { text: 'Withdrawn · money returned', tone: 'text-zinc-500' };
    default:
      if (myBid.amountKobo === 0) {
        return {
          text: myBid.pendingPayment ? 'Payment pending' : 'Payment not completed',
          tone: 'text-zinc-500',
        };
      }
      if (listing.status !== 'active') return { text: 'Closing…', tone: 'text-zinc-500' };
      return myBid.leading
        ? { text: 'Highest bid', tone: 'text-emerald-700' }
        : { text: 'Outbid', tone: 'text-amber-700' };
  }
}

async function Bids() {
  await requireUser('/account/bids');
  const items = await serverApi<MyBidListItemDto[]>('/me/bids');
  if (!items.length) {
    return (
      <p className="text-sm text-zinc-600">
        You haven&apos;t bid on any auctions yet.{' '}
        <Link href="/" className="font-medium underline underline-offset-4">
          Find an event
        </Link>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => {
        const { text, tone } = describe(item);
        const { listing, myBid } = item;
        return (
          <li key={listing.id}>
            <Link
              href={myBid.orderId ? `/orders/${myBid.orderId}` : `/listings/${listing.id}`}
              className="flex flex-col gap-1 rounded-xl border border-zinc-200 p-4 hover:border-zinc-900 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{listing.event.name}</p>
                <p className="text-sm text-zinc-600">
                  {listing.ticketCount} × {listing.ticketType} · ends{' '}
                  {formatEventDate(listing.auctionEndsAt!)}
                </p>
              </div>
              <div className="text-sm sm:text-right">
                <p className="font-medium">
                  {myBid.amountKobo ? `Your bid ${formatPrice(myBid.amountKobo)}` : '—'}
                </p>
                <p className={tone}>
                  {text}
                  {item.currentBidKobo && !myBid.leading && myBid.status === 'active'
                    ? ` · top ${formatPrice(item.currentBidKobo)}`
                    : ''}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function MyBidsPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">My bids</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Bids />
      </Suspense>
    </main>
  );
}
