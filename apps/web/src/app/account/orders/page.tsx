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
      <p className="text-sm text-zinc-600">
        You haven&apos;t bought any tickets yet.{' '}
        <Link href="/" className="font-medium underline underline-offset-4">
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
            className="flex flex-col gap-1 rounded-xl border border-zinc-200 p-4 hover:border-zinc-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{o.event.name}</p>
              <p className="text-sm text-zinc-600">
                {o.ticketCount} × {o.ticketType} · {formatEventDate(o.event.startsAt)}
              </p>
            </div>
            <div className="text-sm sm:text-right">
              <p className="font-medium">{formatPrice(o.totalKobo)}</p>
              <p className="text-zinc-500">{label[o.status]}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function MyOrdersPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-bold tracking-tight">My orders</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Orders />
      </Suspense>
    </main>
  );
}
