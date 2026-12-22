import type { EventDetailDto } from '@resell/shared';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { EventPoster } from '@/components/listings/event-card';
import { ListingCard } from '@/components/listings/listing-card';
import { ButtonLink } from '@/components/ui/button';
import { ApiError } from '@/lib/api/errors';
import { serverApi } from '@/lib/api/server';
import { categoryLabel, formatWhen } from '@/lib/format';

async function EventDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let data: EventDetailDto;
  try {
    data = await serverApi<EventDetailDto>(`/events/${encodeURIComponent(slug)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const { event, listings } = data;
  return (
    <>
      <header className="flex gap-4 sm:gap-6">
        <EventPoster
          name={event.name}
          startsAt={event.startsAt}
          className="size-24 sm:size-32"
          dateOnly
        />
        <div className="flex min-w-0 flex-col gap-2 pt-1">
          <span className="type-eyebrow">
            {categoryLabel[event.category]} · {event.city}
          </span>
          <h1 className="type-display-md sm:type-display-lg">{event.name}</h1>
          <p className="font-semibold">{formatWhen(event.startsAt)}</p>
          <p className="text-[13px] leading-[18px] text-ink-muted">{event.venue}</p>
        </div>
      </header>
      <section className="flex flex-col gap-3" aria-labelledby="listings">
        <h2 id="listings" className="type-display-sm">
          {listings.length} listing{listings.length === 1 ? '' : 's'}
        </h2>
        {listings.length ? (
          listings.map((l) => <ListingCard key={l.id} listing={l} />)
        ) : (
          <p className="text-ink-muted">
            No tickets for sale right now. Check back closer to the day.
          </p>
        )}
      </section>
      <section className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <p>
          <strong className="font-semibold">Got a ticket you can&apos;t use?</strong>{' '}
          <span className="text-ink-muted">List it in a couple of minutes.</span>
        </p>
        <ButtonLink href={`/sell?event=${event.id}`} variant="secondary">
          Sell for this event
        </ButtonLink>
      </section>
    </>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-8" aria-hidden>
      <div className="flex gap-4">
        <div className="size-24 animate-pulse rounded-xl bg-surface-raised sm:size-32" />
        <div className="flex flex-1 flex-col gap-2 pt-2">
          <div className="h-3 w-24 animate-pulse rounded bg-surface-raised" />
          <div className="h-7 w-3/4 animate-pulse rounded bg-surface-raised" />
          <div className="h-4 w-32 animate-pulse rounded bg-surface-raised" />
        </div>
      </div>
      <div className="h-24 animate-pulse rounded-xl bg-surface-raised" />
      <div className="h-24 animate-pulse rounded-xl bg-surface-raised" />
    </div>
  );
}

export default function EventPage({ params }: PageProps<'/events/[slug]'>) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:py-12">
      <Suspense fallback={<Skeleton />}>
        <EventDetail params={params} />
      </Suspense>
    </main>
  );
}
