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
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">Sell a ticket</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-zinc-50" />}>
        <Gate />
      </Suspense>
    </main>
  );
}
