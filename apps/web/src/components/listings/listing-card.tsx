import type { PublicListingDto } from '@resell/shared';
import Link from 'next/link';
import { Countdown } from '@/components/ui/countdown';
import { Icon } from '@/components/ui/icon';
import { Price } from '@/components/ui/price';

/** A listing as a ticket stub: what and who on the left, money past the perforation. */
export function ListingCard({ listing }: { listing: PublicListingDto }) {
  const auction = listing.type === 'auction';
  const { seller } = listing;
  return (
    <Link
      href={`/listings/${listing.id}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] rounded-xl border border-line bg-surface text-ink transition-colors hover:border-line-control"
    >
      <div className="flex min-w-0 flex-col gap-1.5 p-4">
        <span className="text-base leading-[22px] font-semibold">
          {listing.ticketCount} × {listing.ticketType}
          {listing.seatInfo ? ` · ${listing.seatInfo}` : null}
        </span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] leading-[18px] text-ink-muted">
          <span className="truncate">{seller.displayName}</span>
          {seller.rating !== null ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="star" size={14} filled className="text-flood-text" />
              <b className="font-semibold text-ink">{seller.rating.toFixed(1)}</b> (
              {seller.ratingCount})
            </span>
          ) : (
            <span>New seller</span>
          )}
          {listing.ticketsVerified ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="check" size={14} className="text-success" />
              Barcode checked
            </span>
          ) : null}
        </span>
      </div>
      <div className="flex flex-col items-end justify-between gap-2 border-l-2 border-dashed border-line p-4">
        <Price
          kobo={auction ? (listing.currentBidKobo ?? listing.startPriceKobo) : listing.priceKobo}
          label={auction ? (listing.bidCount ? 'Top bid' : 'Starting bid') : 'Price'}
          className="items-end"
        />
        {auction && listing.auctionEndsAt ? <Countdown endsAt={listing.auctionEndsAt} /> : null}
      </div>
    </Link>
  );
}
