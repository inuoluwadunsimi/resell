import type { Metadata } from 'next';
import { Suspense } from 'react';
import { requireUser } from '@/lib/api/server';
import { SellWizard } from './sell-wizard';

export const metadata: Metadata = { title: 'Sell a ticket' };

async function Gate() {
  await requireUser('/sell');
  return <SellWizard />;
}

export default function SellPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
      <h1 className="type-display-md">Sell a ticket</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface-raised" />}>
        <Gate />
      </Suspense>
    </main>
  );
}
