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
import { SellerRating } from '@/components/trust/seller-rating';
import { Badge } from '@/components/ui/badge';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { Price } from '@/components/ui/price';
import { ApiError } from '@/lib/api/errors';
import { getCurrentUser, serverApi } from '@/lib/api/server';
import { formatPrice, formatWhen } from '@/lib/format';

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

  const statusTone =
    listing.status === 'sold' ? 'success' : listing.status === 'reserved' ? 'flood' : 'neutral';

  return (
    <>
      <Link
        href={`/events/${listing.event.slug}`}
        className="inline-flex items-center gap-1.5 self-start text-sm text-ink-muted hover:text-ink"
      >
        <Icon name="arrow-left" size={16} />
        {listing.event.name}
      </Link>
      <header className="flex flex-col gap-2">
        <span className="type-eyebrow">{auction ? 'Auction' : 'Fixed price'}</span>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="type-display-md">
            {listing.ticketCount} × {listing.ticketType}
          </h1>
          {listing.status !== 'active' ? <Badge tone={statusTone}>{listing.status}</Badge> : null}
        </div>
        <p className="text-ink-muted">
          <span className="font-semibold text-ink">{formatWhen(listing.event.startsAt)}</span> ·{' '}
          {listing.event.venue}, {listing.event.city}
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_340px] md:items-start">
        <section
          aria-label={auction ? 'Bidding' : 'Buy'}
          className="rounded-xl border border-line bg-surface p-4 sm:p-5 md:sticky md:top-20 md:order-2"
        >
          {auctionState ? (
            <BidBox
              initial={auctionState}
              isSeller={isSeller}
              walletBalance={wallet?.balanceKobo ?? null}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <Price
                size="xl"
                label={auction ? 'Starting bid' : 'Price'}
                kobo={auction ? listing.startPriceKobo : listing.priceKobo}
                fee={fees ? `+ ${formatPrice(fees.buyerFee)} buyer fee` : undefined}
              />
              {buyable ? (
                <BuyBox
                  listingId={listing.id}
                  priceKobo={listing.priceKobo!}
                  walletBalance={wallet?.balanceKobo ?? null}
                />
              ) : (
                <p className="text-ink-muted">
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

        <div className="flex flex-col gap-6 md:order-1">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-xl border border-line p-4 text-sm sm:p-5">
            {listing.seatInfo ? (
              <>
                <dt className="text-ink-muted">Seats</dt>
                <dd>{listing.seatInfo}</dd>
              </>
            ) : null}
            {listing.faceValueKobo ? (
              <>
                <dt className="text-ink-muted">Face value</dt>
                <dd>
                  <span className="type-num">{formatPrice(listing.faceValueKobo)}</span> each
                </dd>
              </>
            ) : null}
            <dt className="text-ink-muted">Seller</dt>
            <dd>
              <SellerRating seller={listing.seller} />
            </dd>
            <dt className="text-ink-muted">Tickets</dt>
            <dd className="flex items-start gap-1.5">
              {listing.ticketsVerified ? (
                <>
                  <Icon name="check" size={16} className="mt-0.5 text-success" />
                  Barcode checked, not listed elsewhere on Resell
                </>
              ) : (
                'Not barcode-checked'
              )}
            </dd>
          </dl>

          {listing.description ? (
            <section className="flex flex-col gap-1.5">
              <h2 className="type-eyebrow">From the seller</h2>
              <p className="whitespace-pre-line">{listing.description}</p>
            </section>
          ) : null}

          <Notice icon="shield-check" title="Your money is held until after the event">
            The seller is paid only if there&apos;s no dispute.{' '}
            <Link href="/buyer-protection" className="link">
              How buyer protection works
            </Link>
          </Notice>
        </div>
      </div>
    </>
  );
}

export default function ListingPage({ params }: PageProps<'/listings/[id]'>) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:py-10">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-surface-raised" />}>
        <ListingDetail params={params} />
      </Suspense>
    </main>
  );
}
