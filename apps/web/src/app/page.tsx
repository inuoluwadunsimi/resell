import { EVENT_CATEGORIES, type EventSummaryDto } from '@resell/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { ApiStatus, ApiStatusFallback } from '@/components/api-status';
import { EventCard } from '@/components/listings/event-card';
import { Button, ButtonLink } from '@/components/ui/button';
import { controlClass } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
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
    const searching = Boolean(q || city || category);
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-line-control p-6">
        <p className="text-base font-semibold">
          {searching ? 'No events match that search yet.' : 'No tickets listed yet.'}
        </p>
        <p className="text-ink-muted">
          {searching
            ? 'Try another name, or list your own ticket so others can find it.'
            : 'Be the first: list a ticket you can’t use.'}
        </p>
        <div className="flex gap-2">
          <ButtonLink href="/sell" variant="secondary">
            Sell a ticket
          </ButtonLink>
          {searching ? (
            <ButtonLink href="/" variant="ghost">
              Clear search
            </ButtonLink>
          ) : null}
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
      {items.map((event) => (
        <EventCard key={event.id} event={event} />
      ))}
    </div>
  );
}

function EventsSkeleton() {
  return (
    <div className="grid gap-x-6 gap-y-5 md:grid-cols-2" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex gap-3">
          <div className="h-36 w-30 animate-pulse rounded-xl bg-surface-raised" />
          <div className="flex flex-1 flex-col gap-2 pt-2">
            <div className="h-3 w-24 animate-pulse rounded bg-surface-raised" />
            <div className="h-4 w-40 animate-pulse rounded bg-surface-raised" />
            <div className="h-3 w-32 animate-pulse rounded bg-surface-raised" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Home({ searchParams }: PageProps<'/'>) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 pt-8 pb-4 sm:pt-14">
      <section className="flex flex-col gap-4">
        <span className="type-eyebrow">Tickets from fans who can&apos;t go</span>
        <h1 className="type-display-lg sm:type-display-xl">
          Sold out? <span className="block text-pulse">Not on Resell.</span>
        </h1>
        <p className="max-w-[46ch] text-[17px] leading-[26px] text-ink-muted">
          Buy at a fixed price or bid in a timed auction. Your money is held until after the event,
          and the seller is only paid if there&apos;s no problem with your ticket.
        </p>
      </section>

      <form action="/" role="search" className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search events</span>
          <Icon
            name="search"
            size={18}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
          />
          <input
            name="q"
            type="search"
            placeholder="Artists, events, venues"
            className={`${controlClass} h-12 pl-10`}
          />
        </label>
        <label className="sm:w-48">
          <span className="sr-only">Category</span>
          <select name="category" className={`${controlClass} h-12`}>
            <option value="">All categories</option>
            {EVENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryLabel[c]}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="secondary" className="h-12">
          Search
        </Button>
      </form>

      <section className="flex flex-col gap-5" aria-labelledby="upcoming">
        <div className="flex items-end justify-between gap-4">
          <h2 id="upcoming" className="type-display-sm">
            Upcoming
          </h2>
          <Link href="/sell" className="text-sm font-semibold text-pulse-text hover:text-ink">
            Sell yours
          </Link>
        </div>
        <Suspense fallback={<EventsSkeleton />}>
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
