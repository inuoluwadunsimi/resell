import type { AdminUserDto } from '@resell/shared';
import { Suspense } from 'react';
import { UserActions } from '@/components/admin/user-actions';
import { requireAdmin, serverApi } from '@/lib/api/server';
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
        <input
          name="q"
          defaultValue={q}
          placeholder="Name, email, phone or user id"
          aria-label="Search users"
          className="h-11 w-full rounded-lg border border-zinc-300 px-3 text-base outline-none focus:border-zinc-900"
        />
        <button className="h-11 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white">
          Search
        </button>
      </form>
      {users.length ? (
        <ul className="flex flex-col gap-2">
          {users.map((u) => (
            <li
              key={u.id}
              className="flex flex-col gap-2 rounded-xl border border-zinc-200 p-4 text-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {u.displayName ?? 'No name'}
                  {u.role === 'admin' ? <span className="text-sky-700"> · admin</span> : null}
                  {u.status === 'suspended' ? (
                    <span className="text-rose-700"> · suspended</span>
                  ) : null}
                </p>
                <p className="truncate text-zinc-600">
                  {[u.email, u.phone].filter(Boolean).join(' · ')}
                </p>
                <p className="text-zinc-500">
                  Joined {formatShortDate(u.createdAt)} · wallet {formatPrice(u.walletKobo)}
                  {u.strikes ? (
                    <span className="font-medium text-rose-700">
                      {' '}
                      · {u.strikes} lost dispute{u.strikes === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </p>
                {u.suspendedReason ? (
                  <p className="text-rose-700">Reason: {u.suspendedReason}</p>
                ) : null}
                <p className="font-mono text-xs text-zinc-400">{u.id}</p>
              </div>
              {u.role !== 'admin' ? <UserActions user={u} /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600">No users found.</p>
      )}
    </>
  );
}

export default function AdminUsers({ searchParams }: PageProps<'/admin/users'>) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Users</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Users searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </>
  );
}
