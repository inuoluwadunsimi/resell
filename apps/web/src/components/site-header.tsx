import Link from 'next/link';
import { Suspense } from 'react';
import { getCurrentUser } from '@/lib/api/server';

async function UserNav() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) {
    return (
      <Link
        href="/login"
        className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white"
      >
        Sign in
      </Link>
    );
  }
  return (
    <>
      {user.role === 'admin' ? (
        <Link href="/admin" className="text-sm font-medium text-sky-700 hover:text-sky-900">
          Admin
        </Link>
      ) : null}
      <Link
        href="/account"
        className="max-w-40 truncate text-sm font-medium text-zinc-700 hover:text-zinc-900"
      >
        {user.displayName ?? 'Account'}
      </Link>
    </>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-zinc-200">
      <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
        <Link href="/" className="text-lg font-semibold">
          Resell
        </Link>
        <nav className="flex items-center gap-4">
          <Link href="/sell" className="text-sm font-medium text-zinc-700 hover:text-zinc-900">
            Sell
          </Link>
          <Suspense fallback={<span className="h-9 w-16 animate-pulse rounded-lg bg-zinc-100" />}>
            <UserNav />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}
