import type { OrderDto } from '@resell/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ApiError } from '@/lib/api/errors';
import { requireUser, serverApi } from '@/lib/api/server';
import { OrderView } from './order-view';

export const metadata: Metadata = { title: 'Order', robots: { index: false } };

async function Order({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireUser(`/orders/${id}`);
  try {
    return <OrderView initial={await serverApi<OrderDto>(`/orders/${id}`)} />;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export default function OrderPage({ params }: PageProps<'/orders/[id]'>) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface-raised" />}>
        <Order params={params} />
      </Suspense>
    </main>
  );
}
