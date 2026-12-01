'use client';

import type { OrderDto, PaymentDto } from '@resell/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate, formatPrice, formatShortDate } from '@/lib/format';

const POLL_MS = 3_000;

export function OrderView({ initial }: { initial: OrderDto }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const buyer = order.role === 'buyer';

  // While the buyer is paying, ask the API (which asks Paystack) until the order moves on.
  useEffect(() => {
    if (!buyer || order.status !== 'awaiting_payment' || !order.paymentReference) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const payment = await api<PaymentDto>(`/payments/${order.paymentReference}`);
        if (payment.status === 'pending' || cancelled) return;
        setOrder(await api<OrderDto>(`/orders/${order.id}`));
      } catch {
        // Keep polling; a transient error isn't worth showing.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [buyer, order.status, order.paymentReference, order.id]);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      setOrder(await post<OrderDto>(`/orders/${order.id}/cancel`));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-sm text-zinc-500">{buyer ? 'Your order' : 'Your sale'}</p>
        <h1 className="text-2xl font-bold tracking-tight">{order.event.name}</h1>
        <p className="text-zinc-600">
          {formatEventDate(order.event.startsAt)} · {order.event.venue}, {order.event.city}
        </p>
        <p className="text-sm text-zinc-600">
          {order.ticketCount} × {order.ticketType}
          {order.seatInfo ? ` · ${order.seatInfo}` : ''}
        </p>
      </header>

      <StatusPanel order={order} />

      {buyer && order.status === 'awaiting_payment' ? (
        <div className="flex flex-wrap gap-2">
          {order.checkoutUrl ? (
            <a
              href={order.checkoutUrl}
              className="inline-flex h-11 items-center rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white"
            >
              Complete payment
            </a>
          ) : null}
          <Button variant="ghost" onClick={cancel} disabled={busy}>
            Cancel order
          </Button>
        </div>
      ) : null}

      {buyer && order.tickets.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Your tickets</h2>
          <ul className="flex flex-col gap-2">
            {order.tickets.map((t) => (
              <li key={t.id}>
                <a
                  href={`/api/orders/${order.id}/tickets/${t.id}/file`}
                  className="flex items-center justify-between rounded-xl border border-zinc-200 px-4 py-3 text-sm hover:border-zinc-900"
                >
                  <span className="font-medium">Ticket {t.position}</span>
                  <span className="text-zinc-500">
                    Download {t.contentType === 'application/pdf' ? 'PDF' : 'image'}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-xl border border-zinc-200 p-4">
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
          <dt className="text-zinc-500">Tickets</dt>
          <dd className="text-right">{formatPrice(order.priceKobo)}</dd>
          {buyer ? (
            <>
              <dt className="text-zinc-500">Buyer fee</dt>
              <dd className="text-right">{formatPrice(order.buyerFeeKobo)}</dd>
              <dt className="font-medium">Total paid</dt>
              <dd className="text-right font-semibold">{formatPrice(order.totalKobo)}</dd>
            </>
          ) : (
            <>
              <dt className="text-zinc-500">Seller fee</dt>
              <dd className="text-right">−{formatPrice(order.sellerFeeKobo)}</dd>
              <dt className="font-medium">You receive</dt>
              <dd className="text-right font-semibold">{formatPrice(order.sellerPayoutKobo)}</dd>
            </>
          )}
        </dl>
      </section>

      <FormError message={error} />
      <Link
        href={buyer ? '/account/orders' : '/account/listings'}
        className="text-sm font-medium underline underline-offset-4"
      >
        {buyer ? 'All your orders' : 'All your listings'}
      </Link>
    </div>
  );
}

function StatusPanel({ order }: { order: OrderDto }) {
  const buyer = order.role === 'buyer';
  const panel = (tone: string, title: string, body: string) => (
    <div className={`rounded-xl p-4 ${tone}`}>
      <p className="font-semibold">{title}</p>
      <p className="text-sm">{body}</p>
    </div>
  );
  switch (order.status) {
    case 'awaiting_payment':
      return panel(
        'bg-violet-50 text-violet-900',
        buyer ? 'Waiting for your payment' : 'A buyer is paying',
        buyer
          ? `We're holding these tickets for you until ${order.expiresAt ? formatShortDate(order.expiresAt) : 'shortly'}. This page updates when your payment arrives.`
          : 'The listing is reserved while they pay.',
      );
    case 'paid':
      return panel(
        'bg-emerald-50 text-emerald-900',
        buyer ? 'Paid. Your tickets are below.' : 'Sold',
        buyer
          ? `Your payment is held in escrow. The seller is paid ${order.releaseAt ? `after ${formatShortDate(order.releaseAt)}` : 'after the event'}.`
          : `You'll be paid ${order.releaseAt ? `after ${formatShortDate(order.releaseAt)}` : 'after the event'}, to your default bank account.`,
      );
    case 'completed':
      return panel(
        'bg-sky-50 text-sky-900',
        'Completed',
        buyer ? 'Enjoy the event!' : 'Your earnings have been sent to your bank account.',
      );
    case 'cancelled':
      return panel(
        'bg-zinc-100 text-zinc-800',
        'Cancelled',
        buyer
          ? "This order wasn't paid. If money left your account, it will be added to your Resell wallet."
          : 'The buyer did not pay. Your listing is available again.',
      );
  }
}
