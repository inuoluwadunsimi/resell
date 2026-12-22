import type { AdminSummaryDto } from '@resell/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { formatPrice } from '@/lib/format';

const BALANCE_LABELS: Record<string, string> = {
  paystack_balance: 'Paystack balance (ours)',
  escrow: 'Escrow (buyers, until after events)',
  bid_holds: 'Held for live bids',
  platform_fees: 'Platform fees earned',
  paystack_fees: 'Paystack fees paid',
  payouts_in_transit: 'Payouts in transit',
  refunds_in_transit: 'Refunds in transit',
};

async function Summary() {
  await requireAdmin('/admin');
  const s = await serverApi<AdminSummaryDto>('/admin/summary');
  const tiles = [
    ['Open disputes', s.openDisputes, '/admin/disputes'],
    ['Refunds to review', s.refundsNeedingReview, '/admin/money'],
    ['Payouts to review', s.payoutsNeedingReview, '/admin/money'],
    ['Payments to review', s.paymentsNeedingReview, '/admin/money'],
  ] as const;
  return (
    <>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([label, n, href]) => (
          <Link
            key={label}
            href={href}
            className={`rounded-xl border p-4 hover:border-line-control ${n ? 'border-flood-text bg-surface-raised' : 'border-line'}`}
          >
            <p className="text-sm text-ink-muted">{label}</p>
            <p className="text-2xl font-bold">{n}</p>
          </Link>
        ))}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="type-display-sm">Ledger</h2>
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-xl border border-line p-4 text-sm">
          {Object.entries(s.balances)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([code, kobo]) => (
              <div key={code} className="contents">
                <dt className="text-ink-muted">{BALANCE_LABELS[code] ?? code}</dt>
                <dd className="text-right font-medium tabular-nums">{formatPrice(kobo)}</dd>
              </div>
            ))}
        </dl>
      </section>
    </>
  );
}

export default function AdminHome() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
      <Summary />
    </Suspense>
  );
}
