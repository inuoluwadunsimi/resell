import type { WalletDto } from '@resell/shared';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { WalletView } from './wallet-view';

export const metadata: Metadata = { title: 'Wallet' };

async function Wallet() {
  await requireUser('/wallet');
  return <WalletView wallet={await serverApi<WalletDto>('/wallet')} />;
}

export default function WalletPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Wallet</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Optional. Keep money here to buy tickets and bid faster. You can also pay by card or
          transfer every time.
        </p>
      </div>
      <Suspense fallback={<div className="h-56 animate-pulse rounded-xl bg-zinc-50" />}>
        <Wallet />
      </Suspense>
    </main>
  );
}
