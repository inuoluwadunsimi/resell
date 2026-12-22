import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { BankAccounts } from '@/components/bank-accounts';
import { ProfileForm } from '@/components/profile-form';
import { SignOutButton } from '@/components/sign-out-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { requireUser } from '@/lib/api/server';

export const metadata: Metadata = { title: 'Account' };

async function AccountDetails() {
  const user = await requireUser('/account');
  return (
    <>
      <nav aria-label="Your activity" className="grid gap-3 sm:grid-cols-2">
        {[
          {
            href: '/account/orders',
            icon: 'ticket',
            title: 'My orders',
            body: 'Tickets you bought',
          },
          { href: '/account/bids', icon: 'clock', title: 'My bids', body: 'Auctions you’re in' },
          {
            href: '/account/listings',
            icon: 'upload',
            title: 'My listings',
            body: 'Tickets you’re selling',
          },
          {
            href: '/wallet',
            icon: 'wallet',
            title: 'Wallet',
            body: 'Balance, top-ups and withdrawals',
          },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4 hover:border-line-control"
          >
            <Icon name={item.icon as IconName} size={20} className="text-pulse-text" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold">{item.title}</span>
              <span className="text-[13px] leading-[18px] text-ink-muted">{item.body}</span>
            </span>
            <Icon name="arrow-right" size={16} className="text-ink-muted" />
          </Link>
        ))}
      </nav>

      <section className="flex flex-col gap-4">
        <h2 className="type-display-sm">Profile</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {user.phone ? (
            <>
              <dt className="text-ink-muted">Phone</dt>
              <dd>{user.phone}</dd>
            </>
          ) : null}
          {user.email ? (
            <>
              <dt className="text-ink-muted">Email</dt>
              <dd className="truncate">{user.email}</dd>
            </>
          ) : null}
        </dl>
        <ProfileForm initialName={user.displayName ?? ''} />
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="type-display-sm">Payout accounts</h2>
          <p className="text-sm text-ink-muted">
            When you sell, we pay you here after the event. Names are confirmed with your bank.
          </p>
        </div>
        <BankAccounts />
      </section>

      <div>
        <SignOutButton />
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-8 sm:py-12">
      <h1 className="type-display-md">Your account</h1>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface-raised" />}>
        <AccountDetails />
      </Suspense>
    </main>
  );
}
