import { computeFees, type PublicListingDto } from '@resell/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { StatusBadge } from '@/components/listings/status-badge';
import { ApiError } from '@/lib/api/errors';
import { serverApi } from '@/lib/api/server';
import { formatEventDate, formatPrice } from '@/lib/format';

async function ListingDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let listing: PublicListingDto;
  try {
    listing = await serverApi<PublicListingDto>(`/listings/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const auction = listing.type === 'auction';
  const price = auction ? listing.startPriceKobo : listing.priceKobo;
  const fees = price ? computeFees(price) : null;

  return (
    <>
      <Link
        href={`/events/${listing.event.slug}`}
        className="text-sm text-zinc-600 hover:text-zinc-900"
      >
        ← {listing.event.name}
      </Link>
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">
            {listing.ticketCount} × {listing.ticketType}
          </h1>
          {listing.status !== 'active' ? <StatusBadge status={listing.status} /> : null}
        </div>
        <p className="text-zinc-600">
          {formatEventDate(listing.event.startsAt)} · {listing.event.venue}, {listing.event.city}
        </p>
      </header>

      <section className="grid gap-4 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {listing.seatInfo ? (
            <>
              <dt className="text-zinc-500">Seats</dt>
              <dd>{listing.seatInfo}</dd>
            </>
          ) : null}
          {listing.faceValueKobo ? (
            <>
              <dt className="text-zinc-500">Face value</dt>
              <dd>{formatPrice(listing.faceValueKobo)} each</dd>
            </>
          ) : null}
          <dt className="text-zinc-500">Seller</dt>
          <dd>{listing.seller.displayName}</dd>
          <dt className="text-zinc-500">Tickets</dt>
          <dd>
            {listing.ticketsVerified
              ? 'Barcode checked, not listed elsewhere on Resell'
              : 'Not barcode-checked'}
          </dd>
        </dl>
        <div className="flex flex-col gap-3 sm:items-end">
          <div className="sm:text-right">
            <p className="text-sm text-zinc-500">{auction ? 'Starting bid' : 'Price'}</p>
            <p className="text-3xl font-bold">{formatPrice(price)}</p>
            {fees ? (
              <p className="text-xs text-zinc-500">+ {formatPrice(fees.buyerFee)} buyer fee</p>
            ) : null}
            {auction ? (
              <p className="mt-1 text-sm text-zinc-600">
                Ends {formatEventDate(listing.auctionEndsAt!)}
                {listing.hasReserve ? ' · Reserve price' : ''}
              </p>
            ) : null}
          </div>
          <button
            disabled
            title="Checkout is coming soon"
            className="h-11 w-full rounded-lg bg-zinc-900 px-6 text-sm font-medium text-white disabled:bg-zinc-400 sm:w-auto"
          >
            {auction ? 'Bidding opens soon' : 'Checkout coming soon'}
          </button>
        </div>
      </section>

      {listing.description ? (
        <section>
          <h2 className="mb-1 text-sm font-semibold">From the seller</h2>
          <p className="whitespace-pre-line text-sm text-zinc-700">{listing.description}</p>
        </section>
      ) : null}

      <p className="text-xs text-zinc-500">
        Your payment is held in escrow. The seller is paid only after the event, if there&apos;s no
        dispute.
      </p>
    </>
  );
}

export default function ListingPage({ params }: PageProps<'/listings/[id]'>) {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-zinc-50" />}>
        <ListingDetail params={params} />
      </Suspense>
    </main>
  );
}
