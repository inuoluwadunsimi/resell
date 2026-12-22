import type { PayoutDto, WalletDto } from '@resell/shared';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { WalletView } from './wallet-view';

export const metadata: Metadata = { title: 'Wallet' };

async function Wallet() {
  await requireUser('/wallet');
  const [wallet, payouts] = await Promise.all([
    serverApi<WalletDto>('/wallet'),
    serverApi<PayoutDto[]>('/wallet/payouts'),
  ]);
  return <WalletView wallet={wallet} payouts={payouts} />;
}

export default function WalletPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <div>
        <h1 className="type-display-md">Wallet</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Optional. Keep money here to buy tickets and bid faster, or pay by card or transfer each
          time. Sale earnings land here before they&apos;re sent to your bank.
        </p>
      </div>
      <Suspense fallback={<div className="h-56 animate-pulse rounded-xl bg-surface-raised" />}>
        <Wallet />
      </Suspense>
    </main>
  );
}
