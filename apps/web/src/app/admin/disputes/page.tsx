import { DISPUTE_REASON_LABELS, type AdminDisputeListItemDto } from '@resell/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { formatPrice, formatShortDate } from '@/lib/format';

type Search = { status?: string };

async function Disputes({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin('/admin/disputes');
  const status = (await searchParams).status === 'resolved' ? 'resolved' : 'open';
  const items = await serverApi<AdminDisputeListItemDto[]>(`/admin/disputes?status=${status}`);
  return (
    <>
      <div className="flex gap-2 text-sm">
        {(['open', 'resolved'] as const).map((s) => (
          <Link
            key={s}
            href={`/admin/disputes?status=${s}`}
            className={`rounded-full px-3 py-1 ${s === status ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700'}`}
          >
            {s === 'open' ? 'Open' : 'Resolved'}
          </Link>
        ))}
      </div>
      {items.length ? (
        <ul className="flex flex-col gap-2">
          {items.map((d) => (
            <li key={d.id}>
              <Link
                href={`/admin/disputes/${d.id}`}
                className="flex flex-col gap-1 rounded-xl border border-zinc-200 p-4 text-sm hover:border-zinc-900 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{d.eventName}</p>
                  <p className="text-zinc-600">{DISPUTE_REASON_LABELS[d.reason]}</p>
                  <p className="text-zinc-500">
                    Buyer {d.buyer.displayName ?? d.buyer.id.slice(0, 8)} · Seller{' '}
                    {d.seller.displayName ?? d.seller.id.slice(0, 8)}
                    {d.seller.strikes ? (
                      <span className="font-medium text-rose-700">
                        {' '}
                        ({d.seller.strikes} strike{d.seller.strikes === 1 ? '' : 's'})
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="text-zinc-600 sm:text-right">
                  <p className="font-semibold text-zinc-900">{formatPrice(d.totalKobo)}</p>
                  <p>
                    {d.outcome === 'refund_buyer'
                      ? 'Refunded'
                      : d.outcome === 'release_seller'
                        ? 'Released'
                        : `${d.messageCount} message${d.messageCount === 1 ? '' : 's'}`}{' '}
                    · {formatShortDate(d.createdAt)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600">No {status} disputes.</p>
      )}
    </>
  );
}

export default function AdminDisputes({ searchParams }: PageProps<'/admin/disputes'>) {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Disputes</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Disputes searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </>
  );
}
