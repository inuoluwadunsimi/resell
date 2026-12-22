import type { AdminUserDto } from '@resell/shared';
import { Suspense } from 'react';
import { UserActions } from '@/components/admin/user-actions';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { formatPrice, formatShortDate } from '@/lib/format';

type Search = { q?: string };

async function Users({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin('/admin/users');
  const q = (await searchParams).q?.trim() ?? '';
  const users = await serverApi<AdminUserDto[]>(
    `/admin/users${q ? `?q=${encodeURIComponent(q.slice(0, 100))}` : ''}`,
  );
  return (
    <>
      <form className="flex gap-2" action="/admin/users">
        <Input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Name, email, phone or user id"
          aria-label="Search users"
        />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {users.length ? (
        <ul className="flex flex-col gap-2">
          {users.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-2 rounded-xl border border-line p-4 text-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {u.displayName ?? 'No name'}
                  {u.role === 'admin' ? <span className="text-pulse-text"> · admin</span> : null}
                  {u.status === 'suspended' ? (
                    <span className="text-danger"> · suspended</span>
                  ) : null}
                </p>
                <p className="truncate text-ink-muted">
                  {[u.email, u.phone].filter(Boolean).join(' · ')}
                </p>
                <p className="text-ink-muted">
                  Joined {formatShortDate(u.createdAt)} · wallet {formatPrice(u.walletKobo)}
                  {u.strikes ? (
                    <span className="font-medium text-danger">
                      {' '}
                      · {u.strikes} lost dispute{u.strikes === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </p>
                {u.suspendedReason ? (
                  <p className="text-danger">Reason: {u.suspendedReason}</p>
                ) : null}
                <p className="font-mono text-xs text-ink-muted">{u.id}</p>
              </div>
              {u.role !== 'admin' ? <UserActions user={u} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">No users found.</p>
      )}
    </>
  );
}

export default function AdminUsers({ searchParams }: PageProps<'/admin/users'>) {
  return (
    <>
      <h1 className="type-display-md">Users</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
        <Users searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </>
  );
}
