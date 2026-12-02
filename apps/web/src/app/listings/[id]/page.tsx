import {
  computeFees,
  type AuctionDto,
  type PublicListingDto,
  type WalletDto,
} from '@resell/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { BidBox } from '@/components/listings/bid-box';
import { BuyBox } from '@/components/listings/buy-box';
import { StatusBadge } from '@/components/listings/status-badge';
import { SellerRating } from '@/components/trust/seller-rating';
import { ApiError } from '@/lib/api/errors';
import { getCurrentUser, serverApi } from '@/lib/api/server';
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
  const user = await getCurrentUser();
  const isSeller = user?.id === listing.seller.id;
  const wallet = user && !isSeller ? await serverApi<WalletDto>('/wallet') : null;
  const auction = listing.type === 'auction';
  const auctionState =
    auction && listing.status !== 'draft' && listing.status !== 'cancelled'
      ? await serverApi<AuctionDto>(`/listings/${id}/auction`)
      : null;
  const buyable = !auction && listing.status === 'active' && !isSeller && listing.priceKobo;
  const fees = listing.priceKobo ? computeFees(listing.priceKobo) : null;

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

      <section className="grid gap-6 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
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
          <dd>
            <SellerRating seller={listing.seller} />
          </dd>
          <dt className="text-zinc-500">Tickets</dt>
          <dd>
            {listing.ticketsVerified
              ? 'Barcode checked, not listed elsewhere on Resell'
              : 'Not barcode-checked'}
          </dd>
        </dl>
        {auctionState ? (
          <BidBox
            initial={auctionState}
            isSeller={isSeller}
            walletBalance={wallet?.balanceKobo ?? null}
          />
        ) : (
          <div className="flex flex-col gap-3 sm:items-end">
            <div className="sm:text-right">
              <p className="text-sm text-zinc-500">{auction ? 'Starting bid' : 'Price'}</p>
              <p className="text-3xl font-bold">
                {formatPrice(auction ? listing.startPriceKobo : listing.priceKobo)}
              </p>
              {fees ? (
                <p className="text-xs text-zinc-500">+ {formatPrice(fees.buyerFee)} buyer fee</p>
              ) : null}
            </div>
            {buyable ? (
              <BuyBox
                listingId={listing.id}
                priceKobo={listing.priceKobo!}
                walletBalance={wallet?.balanceKobo ?? null}
              />
            ) : (
              <p className="text-sm text-zinc-600">
                {isSeller
                  ? 'This is your listing.'
                  : listing.status === 'reserved'
                    ? 'Someone is paying for this right now. Check back in a few minutes.'
                    : listing.status === 'sold'
                      ? 'Sold.'
                      : 'Not available.'}
              </p>
            )}
          </div>
        )}
      </section>

      {listing.description ? (
        <section>
          <h2 className="mb-1 text-sm font-semibold">From the seller</h2>
          <p className="whitespace-pre-line text-sm text-zinc-700">{listing.description}</p>
        </section>
      ) : null}

      <p className="text-xs text-zinc-500">
        Your payment is held in escrow. The seller is paid only after the event, if there&apos;s no
        dispute.{' '}
        <Link href="/buyer-protection" className="underline underline-offset-2">
          How buyer protection works
        </Link>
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
