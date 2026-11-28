import { computeFees, formatNaira, nairaToKobo } from '@resell/shared';
import { Suspense } from 'react';
import { ApiStatus, ApiStatusFallback } from '@/components/api-status';

const example = computeFees(nairaToKobo(50_000));

export default function Home() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-16">
      <header className="flex items-center justify-between">
        <span className="text-lg font-semibold">Resell</span>
        <Suspense fallback={<ApiStatusFallback />}>
          <ApiStatus />
        </Suspense>
      </header>

      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Can&apos;t make the show? Resell your ticket.
        </h1>
        <p className="text-zinc-600">
          Set a fixed price or run a timed auction. Buyers pay into escrow and sellers get paid
          after the event.
        </p>
      </section>

      <section className="rounded-xl border border-zinc-200 p-4 text-sm">
        <p className="mb-2 font-medium">Example: ticket sold for {formatNaira(example.price)}</p>
        <dl className="grid grid-cols-2 gap-y-1 text-zinc-600">
          <dt>Buyer pays</dt>
          <dd className="text-right">{formatNaira(example.buyerTotal)}</dd>
          <dt>Seller receives</dt>
          <dd className="text-right">{formatNaira(example.sellerPayout)}</dd>
        </dl>
      </section>
    </main>
  );
}
