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
            className={`inline-flex h-9 items-center rounded-full px-3.5 text-sm font-semibold ${s === status ? 'bg-pulse text-on-pulse' : 'bg-surface-raised text-ink-muted hover:text-ink'}`}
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
                className="flex flex-col gap-1 rounded-xl border border-line p-4 text-sm hover:border-line-control sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium">{d.eventName}</p>
                  <p className="text-ink-muted">{DISPUTE_REASON_LABELS[d.reason]}</p>
                  <p className="text-ink-muted">
                    Buyer {d.buyer.displayName ?? d.buyer.id.slice(0, 8)} · Seller{' '}
                    {d.seller.displayName ?? d.seller.id.slice(0, 8)}
                    {d.seller.strikes ? (
                      <span className="font-medium text-danger">
                        {' '}
                        ({d.seller.strikes} strike{d.seller.strikes === 1 ? '' : 's'})
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="text-ink-muted sm:text-right">
                  <p className="font-semibold text-ink">{formatPrice(d.totalKobo)}</p>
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
        <p className="text-sm text-ink-muted">No {status} disputes.</p>
      )}
    </>
  );
}

export default function AdminDisputes({ searchParams }: PageProps<'/admin/disputes'>) {
  return (
    <>
      <h1 className="type-display-md">Disputes</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
        <Disputes searchParams={searchParams as Promise<Search>} />
      </Suspense>
    </>
  );
}
