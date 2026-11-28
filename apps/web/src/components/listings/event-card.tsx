import type { EventSummaryDto } from '@resell/shared';
import Link from 'next/link';
import { categoryLabel, formatEventDate, formatPrice } from '@/lib/format';

export function EventCard({ event }: { event: EventSummaryDto }) {
  return (
    <Link
      href={`/events/${event.slug}`}
      className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-4 transition-colors hover:border-zinc-400"
    >
      <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
        {categoryLabel[event.category]} · {event.city}
      </span>
      <span className="text-lg font-semibold leading-snug">{event.name}</span>
      <span className="text-sm text-zinc-600">
        {formatEventDate(event.startsAt)} · {event.venue}
      </span>
      <span className="mt-1 text-sm">
        <span className="font-semibold">From {formatPrice(event.minPriceKobo)}</span>
        <span className="text-zinc-500">
          {' '}
          · {event.activeListingCount} listing{event.activeListingCount === 1 ? '' : 's'}
        </span>
      </span>
    </Link>
  );
}
