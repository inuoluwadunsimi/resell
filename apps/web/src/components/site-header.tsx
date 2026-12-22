import Link from 'next/link';
import { Suspense } from 'react';
import { buttonClass } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Logo } from '@/components/ui/logo';
import { getCurrentUser } from '@/lib/api/server';

async function UserNav() {
  const user = await getCurrentUser().catch(() => null);
  if (!user) {
    return (
      <Link href="/login" className={buttonClass({ variant: 'ghost', size: 'sm' })}>
        Sign in
      </Link>
    );
  }
  return (
    <>
      {user.role === 'admin' ? (
        <Link href="/admin" className={buttonClass({ variant: 'ghost', size: 'sm' })}>
          Admin
        </Link>
      ) : null}
      <Link
        href="/account"
        className={buttonClass({ variant: 'ghost', size: 'sm', className: 'max-w-44' })}
      >
        <Icon name="user" size={16} />
        <span className="hidden truncate sm:inline">{user.displayName ?? 'Account'}</span>
        <span className="sr-only sm:hidden">Account</span>
      </Link>
    </>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ground/92 backdrop-blur">
      <div className="mx-auto flex h-15 max-w-5xl items-center justify-between gap-3 px-4">
        <Link href="/" aria-label="Resell home" className="rounded text-ink">
          <Logo size={22} label="" className="sm:hidden" variant="mark" />
          <Logo size={22} label="" className="hidden sm:block" />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          <Link href="/sell" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
            Sell tickets
          </Link>
          <Suspense fallback={<span className="h-9 w-20" aria-hidden />}>
            <UserNav />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}
