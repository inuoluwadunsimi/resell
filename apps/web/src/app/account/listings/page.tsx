import type { SellerListingDto } from '@resell/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { MyListings } from './my-listings';

export const metadata: Metadata = { title: 'My listings' };

async function Listings() {
  await requireUser('/account/listings');
  return <MyListings initial={await serverApi<SellerListingDto[]>('/me/listings')} />;
}

export default function MyListingsPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">My listings</h1>
        <Link
          href="/sell"
          className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white"
        >
          Sell a ticket
        </Link>
      </div>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Listings />
      </Suspense>
    </main>
  );
}
