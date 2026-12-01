import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { BankAccounts } from '@/components/bank-accounts';
import { ProfileForm } from '@/components/profile-form';
import { SignOutButton } from '@/components/sign-out-button';
import { requireUser } from '@/lib/api/server';

export const metadata: Metadata = { title: 'Account' };

async function AccountDetails() {
  const user = await requireUser('/account');
  return (
    <>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Profile</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {user.phone ? (
            <>
              <dt className="text-zinc-500">Phone</dt>
              <dd>{user.phone}</dd>
            </>
          ) : null}
          {user.email ? (
            <>
              <dt className="text-zinc-500">Email</dt>
              <dd className="truncate">{user.email}</dd>
            </>
          ) : null}
        </dl>
        <ProfileForm initialName={user.displayName ?? ''} />
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-lg font-semibold">Payout accounts</h2>
          <p className="text-sm text-zinc-600">
            When you sell, we pay you here after the event. Names are confirmed with your bank.
          </p>
        </div>
        <BankAccounts />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Buying</h2>
        <Link href="/account/orders" className="text-sm font-medium underline underline-offset-4">
          My orders →
        </Link>
        <Link href="/account/bids" className="text-sm font-medium underline underline-offset-4">
          My bids →
        </Link>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Wallet</h2>
        <Link href="/wallet" className="text-sm font-medium underline underline-offset-4">
          Balance, top-ups and withdrawals →
        </Link>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Selling</h2>
        <Link href="/account/listings" className="text-sm font-medium underline underline-offset-4">
          My listings →
        </Link>
      </section>

      <div>
        <SignOutButton />
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">Your account</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-zinc-50" />}>
        <AccountDetails />
      </Suspense>
    </main>
  );
}
