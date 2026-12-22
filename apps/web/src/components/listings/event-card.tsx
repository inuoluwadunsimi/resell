import type { EventSummaryDto } from '@resell/shared';
import Link from 'next/link';
import { categoryLabel, dateChip, formatPrice, formatWhen } from '@/lib/format';

/** Poster tile with a date chip. The name is decorative there and repeated for screen readers. */
export function EventPoster({
  name,
  startsAt,
  className = 'h-36 w-30',
  dateOnly = false,
}: {
  name: string;
  startsAt: string;
  className?: string;
  /** Just the date, for headers where the name is already set large beside it. */
  dateOnly?: boolean;
}) {
  const chip = dateChip(startsAt);
  if (dateOnly) {
    return (
      <div
        aria-hidden
        className={`flex shrink-0 flex-col items-center justify-center rounded-xl bg-pulse text-on-pulse ${className}`}
      >
        <b className="font-display text-[44px] leading-none font-black">{chip.day}</b>
        <span className="mt-1 text-xs leading-4 font-semibold tracking-[0.08em]">{chip.month}</span>
      </div>
    );
  }
  return (
    <div
      aria-hidden
      className={`relative flex shrink-0 flex-col justify-end overflow-hidden rounded-xl bg-pulse p-2 text-on-pulse ${className}`}
    >
      <span className="absolute top-2 left-2 flex min-w-9 flex-col items-center rounded bg-ink px-1.5 py-1 text-ground">
        <b className="font-display text-base leading-none font-black">{chip.day}</b>
        <span className="text-[10px] leading-3.5 font-semibold tracking-[0.08em]">
          {chip.month}
        </span>
      </span>
      <span
        lang="en"
        className="line-clamp-4 text-[13px] leading-[1.1] font-bold hyphens-auto uppercase"
      >
        {name}
      </span>
    </div>
  );
}

export function EventCard({ event }: { event: EventSummaryDto }) {
  const count = event.activeListingCount;
  return (
    <Link href={`/events/${event.slug}`} className="group flex gap-3 rounded-xl text-ink">
      <EventPoster name={event.name} startsAt={event.startsAt} />
      <div className="flex min-w-0 flex-col gap-1.5 pt-1">
        <span className="sr-only">{event.name}</span>
        <span className="type-eyebrow">
          {categoryLabel[event.category]} · {event.city}
        </span>
        <span className="text-base leading-[22px] font-semibold group-hover:text-pulse-text">
          {formatWhen(event.startsAt)}
        </span>
        <span className="text-[13px] leading-[18px] text-ink-muted">{event.venue}</span>
        <span className="text-[13px] leading-[18px] text-ink-muted">
          {count} listing{count === 1 ? '' : 's'}
          {event.minPriceKobo != null ? (
            <>
              {' · from '}
              <b className="type-num text-ink">{formatPrice(event.minPriceKobo)}</b>
            </>
          ) : null}
        </span>
      </div>
    </Link>
  );
}
