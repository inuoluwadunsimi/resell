import type { EventDetailDto } from '@resell/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListingCard } from '@/components/listings/listing-card';
import { ApiError } from '@/lib/api/errors';
import { serverApi } from '@/lib/api/server';
import { categoryLabel, formatEventDate } from '@/lib/format';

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
      <header className="flex flex-col gap-1">
        <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
          {categoryLabel[event.category]} · {event.city}
        </span>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{event.name}</h1>
        <p className="text-zinc-600">
          {formatEventDate(event.startsAt)} · {event.venue}
        </p>
      </header>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          {listings.length} listing{listings.length === 1 ? '' : 's'}
        </h2>
        {listings.length ? (
          listings.map((l) => <ListingCard key={l.id} listing={l} />)
        ) : (
          <p className="text-sm text-zinc-600">No tickets for sale right now.</p>
        )}
        <Link
          href={`/sell?event=${event.id}`}
          className="text-sm font-medium underline underline-offset-4"
        >
          Have a ticket for this event? Sell it
        </Link>
      </section>
    </>
  );
}

export default function EventPage({ params }: PageProps<'/events/[slug]'>) {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-10">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-zinc-50" />}>
        <EventDetail params={params} />
      </Suspense>
    </main>
  );
}
