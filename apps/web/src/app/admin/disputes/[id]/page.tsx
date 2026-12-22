import type { AdminDisputeDto } from '@resell/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ResolveDispute } from '@/components/admin/resolve-dispute';
import { DisputeThread } from '@/components/trust/dispute-thread';
import { ApiError } from '@/lib/api/errors';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { formatEventDate, formatPrice } from '@/lib/format';

async function Dispute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await requireAdmin(`/admin/disputes/${id}`);
  let d: AdminDisputeDto;
  try {
    d = await serverApi<AdminDisputeDto>(`/admin/disputes/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const o = d.order;
  const person = (p: AdminDisputeDto['buyer'], role: string) => (
    <Link href={`/admin/users?q=${p.id}`} className="link">
      {p.displayName ?? `${role} ${p.id.slice(0, 8)}`}
      {p.strikes ? ` (${p.strikes} strike${p.strikes === 1 ? '' : 's'})` : ''}
    </Link>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-4">
        <header>
          <h1 className="type-display-md">{o.event.name}</h1>
          <p className="text-sm text-ink-muted">
            {formatEventDate(o.event.startsAt)} · {o.event.venue}, {o.event.city}
          </p>
        </header>
        <DisputeThread orderId={o.id} initial={d} />
      </div>
      <aside className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border border-line p-4 text-sm">
          <dt className="text-ink-muted">Buyer</dt>
          <dd>{person(d.buyer, 'Buyer')}</dd>
          <dt className="text-ink-muted">Seller</dt>
          <dd>{person(d.seller, 'Seller')}</dd>
          <dt className="text-ink-muted">Tickets</dt>
          <dd>
            {o.ticketCount} × {o.ticketType}
          </dd>
          <dt className="text-ink-muted">Paid</dt>
          <dd>
            {formatPrice(o.totalKobo)} ({o.paymentMethod})
          </dd>
          <dt className="text-ink-muted">Order</dt>
          <dd>{o.status}</dd>
          <dt className="text-ink-muted">Paid at</dt>
          <dd>{o.paidAt ? formatEventDate(o.paidAt) : '—'}</dd>
          <dt className="text-ink-muted">Release</dt>
          <dd>{o.releaseAt ? formatEventDate(o.releaseAt) : '—'}</dd>
          <dt className="text-ink-muted">Opened by buyer</dt>
          <dd>{o.ticketsFirstViewedAt ? formatEventDate(o.ticketsFirstViewedAt) : 'Never'}</dd>
        </dl>
        <section className="flex flex-col gap-1 text-sm">
          <h2 className="font-semibold">Ticket files</h2>
          {d.tickets.map((t) => (
            <a
              key={t.id}
              href={`/api/admin/disputes/${d.id}/tickets/${t.id}/file`}
              className="link"
            >
              Ticket {t.position}
              {t.barcodeDetected ? ' (barcode read at upload)' : ' (no barcode)'}
            </a>
          ))}
        </section>
        {d.status === 'open' ? <ResolveDispute disputeId={d.id} /> : null}
      </aside>
    </div>
  );
}

export default function AdminDisputePage({ params }: PageProps<'/admin/disputes/[id]'>) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface-raised" />}>
      <Dispute params={params} />
    </Suspense>
  );
}
