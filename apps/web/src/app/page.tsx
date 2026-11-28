import { EVENT_CATEGORIES, type EventSummaryDto } from '@resell/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { ApiStatus, ApiStatusFallback } from '@/components/api-status';
import { EventCard } from '@/components/listings/event-card';
import { serverApi } from '@/lib/api/server';
import { categoryLabel } from '@/lib/format';

type Search = { q?: string; city?: string; category?: string };

async function Events({ searchParams }: { searchParams: Promise<Search> }) {
  const { q, city, category } = await searchParams;
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (city) query.set('city', city);
  if (category && (EVENT_CATEGORIES as readonly string[]).includes(category))
    query.set('category', category);
  const { items } = await serverApi<{ items: EventSummaryDto[] }>(`/events?${query}`).catch(() => ({
    items: [],
  }));

  if (!items.length) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-600">
        {q || city || category ? 'No events match your search yet.' : 'No tickets listed yet.'}{' '}
        <Link href="/sell" className="font-medium text-zinc-900 underline underline-offset-4">
          Sell a ticket
        </Link>
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((event) => (
        <EventCard key={event.id} event={event} />
      ))}
    </div>
  );
}

export default function Home({ searchParams }: PageProps<'/'>) {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-10">
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Can&apos;t make the show? Resell your ticket.
        </h1>
        <p className="text-zinc-600">
          Fixed price or timed auction. Buyers pay into escrow and sellers get paid after the event.
        </p>
        <div className="flex gap-2">
          <Link
            href="/sell"
            className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white"
          >
            Sell a ticket
          </Link>
        </div>
      </section>

      <form action="/" className="flex flex-col gap-2 sm:flex-row">
        <input
          name="q"
          placeholder="Search events, artists, venues"
          className="h-11 flex-1 rounded-lg border border-zinc-300 px-3 text-base outline-none focus:border-zinc-900"
        />
        <select
          name="category"
          className="h-11 rounded-lg border border-zinc-300 bg-white px-3 text-base"
        >
          <option value="">All categories</option>
          {EVENT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {categoryLabel[c]}
            </option>
          ))}
        </select>
        <button className="h-11 rounded-lg border border-zinc-300 px-4 text-sm font-medium hover:bg-zinc-50">
          Search
        </button>
      </form>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Upcoming events</h2>
        <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
          <Events searchParams={searchParams as Promise<Search>} />
        </Suspense>
      </section>

      <footer>
        <Suspense fallback={<ApiStatusFallback />}>
          <ApiStatus />
        </Suspense>
      </footer>
    </main>
  );
}
