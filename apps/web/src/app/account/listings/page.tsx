import type { SellerListingDto } from '@resell/shared';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { ButtonLink } from '@/components/ui/button';
import { MyListings } from './my-listings';

export const metadata: Metadata = { title: 'My listings' };

async function Listings() {
  await requireUser('/account/listings');
  return <MyListings initial={await serverApi<SellerListingDto[]>('/me/listings')} />;
}

export default function MyListingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div className="flex items-center justify-between">
        <h1 className="type-display-md">My listings</h1>
        <ButtonLink href="/sell" variant="secondary" size="sm">
          Sell a ticket
        </ButtonLink>
      </div>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
        <Listings />
      </Suspense>
    </main>
  );
}
