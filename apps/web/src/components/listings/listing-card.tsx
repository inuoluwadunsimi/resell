import type { PublicListingDto } from '@resell/shared';
import Link from 'next/link';
import { formatPrice, formatShortDate } from '@/lib/format';

export function ListingCard({ listing }: { listing: PublicListingDto }) {
  const auction = listing.type === 'auction';
  return (
    <Link
      href={`/listings/${listing.id}`}
      className="flex items-center justify-between gap-4 rounded-xl border border-zinc-200 p-4 transition-colors hover:border-zinc-400"
    >
      <div className="min-w-0">
        <p className="font-medium">
          {listing.ticketCount} × {listing.ticketType}
          {listing.seatInfo ? <span className="text-zinc-500"> · {listing.seatInfo}</span> : null}
        </p>
        <p className="text-sm text-zinc-600">
          {listing.seller.displayName}
          {listing.seller.rating !== null ? (
            <span>
              {' '}
              · <span className="text-amber-500">★</span> {listing.seller.rating.toFixed(1)} (
              {listing.seller.ratingCount})
            </span>
          ) : null}
          {listing.ticketsVerified ? (
            <span className="text-emerald-700"> · Barcode checked</span>
          ) : null}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="font-semibold">
          {formatPrice(
            auction ? (listing.currentBidKobo ?? listing.startPriceKobo) : listing.priceKobo,
          )}
        </p>
        <p className="text-xs text-zinc-500">
          {auction
            ? `${listing.bidCount ? `${listing.bidCount} ${listing.bidCount === 1 ? 'bid' : 'bids'}` : 'No bids'} · ends ${formatShortDate(listing.auctionEndsAt!)}`
            : 'Buy now'}
        </p>
      </div>
    </Link>
  );
}
