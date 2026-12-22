import type { OrderDto } from '@resell/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { requireUser, serverApi } from '@/lib/api/server';
import { formatEventDate, formatPrice } from '@/lib/format';

export const metadata: Metadata = { title: 'My orders' };

const label: Record<OrderDto['status'], string> = {
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

async function Orders() {
  await requireUser('/account/orders');
  const orders = await serverApi<OrderDto[]>('/me/orders');
  if (!orders.length) {
    return (
      <p className="text-sm text-ink-muted">
        You haven&apos;t bought any tickets yet.{' '}
        <Link href="/" className="link font-semibold">
          Find an event
        </Link>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {orders.map((o) => (
        <li key={o.id}>
          <Link
            href={`/orders/${o.id}`}
            className="flex flex-col gap-1 rounded-xl border border-line bg-surface p-4 hover:border-line-control sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate font-semibold">{o.event.name}</p>
              <p className="text-sm text-ink-muted">
                {o.ticketCount} × {o.ticketType} · {formatEventDate(o.event.startsAt)}
              </p>
            </div>
            <div className="text-sm sm:text-right">
              <p className="type-num text-base">{formatPrice(o.totalKobo)}</p>
              <p className="text-ink-muted">{label[o.status]}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function MyOrdersPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <h1 className="type-display-md">My orders</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
        <Orders />
      </Suspense>
    </main>
  );
}
