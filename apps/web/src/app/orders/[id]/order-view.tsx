'use client';

import type { DisputeDto, OrderDto, PaymentDto } from '@resell/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, buttonClass } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Notice } from '@/components/ui/notice';
import { DisputeThread, OpenDisputeForm } from '@/components/trust/dispute-thread';
import { RateSeller } from '@/components/trust/rate-seller';
import { Stars } from '@/components/trust/seller-rating';
import { FormError } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatPrice, formatShortDate, formatWhen } from '@/lib/format';

const POLL_MS = 3_000;

export function OrderView({ initial }: { initial: OrderDto }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<DisputeDto | null>(null);
  const buyer = order.role === 'buyer';

  async function refresh() {
    try {
      setOrder(await api<OrderDto>(`/orders/${order.id}`));
    } catch (err) {
      setError(messageOf(err));
    }
  }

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
        <p className="type-eyebrow">{buyer ? 'Your order' : 'Your sale'}</p>
        <h1 className="type-display-md">{order.event.name}</h1>
        <p className="text-ink-muted">
          <span className="font-semibold text-ink">{formatWhen(order.event.startsAt)}</span> ·{' '}
          {order.event.venue}, {order.event.city}
        </p>
        <p className="text-sm">
          {order.ticketCount} × {order.ticketType}
          {order.seatInfo ? ` · ${order.seatInfo}` : ''}
        </p>
      </header>

      <StatusPanel order={order} />

      {buyer && order.status === 'awaiting_payment' ? (
        <div className="flex flex-wrap gap-2">
          {order.checkoutUrl ? (
            <a href={order.checkoutUrl} className={buttonClass({ size: 'lg' })}>
              Complete payment
            </a>
          ) : null}
          <Button variant="ghost" size="lg" onClick={cancel} loading={busy}>
            Cancel order
          </Button>
        </div>
      ) : null}

      {buyer && order.tickets.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="type-display-sm">Your tickets</h2>
          <ul className="flex flex-col gap-2">
            {order.tickets.map((t) => (
              <li key={t.id}>
                <a
                  href={`/api/orders/${order.id}/tickets/${t.id}/file`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] rounded-xl border border-line bg-surface text-sm hover:border-line-control"
                >
                  <span className="flex items-center gap-2 p-4 font-semibold">
                    <Icon name="ticket" size={18} className="text-pulse-text" />
                    Ticket {t.position}
                  </span>
                  <span className="flex items-center border-l-2 border-dashed border-line p-4 font-semibold text-pulse-text">
                    Download {t.contentType === 'application/pdf' ? 'PDF' : 'image'}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {order.dispute ? (
        <DisputeThread orderId={order.id} initial={opened} />
      ) : order.canDispute ? (
        <OpenDisputeForm
          orderId={order.id}
          onOpened={(d) => {
            setOpened(d);
            void refresh();
          }}
        />
      ) : null}

      {buyer && order.rating ? (
        <p className="text-sm text-ink-muted">
          You rated the seller <Stars score={order.rating.score} />
          {order.rating.comment ? ` · “${order.rating.comment}”` : ''}
        </p>
      ) : buyer && order.canRate ? (
        <RateSeller orderId={order.id} onRated={refresh} />
      ) : null}

      <section className="rounded-xl border border-line bg-surface p-4">
        <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
          <dt className="text-ink-muted">Tickets</dt>
          <dd className="type-num text-right">{formatPrice(order.priceKobo)}</dd>
          {buyer ? (
            <>
              <dt className="text-ink-muted">Buyer fee</dt>
              <dd className="type-num text-right">{formatPrice(order.buyerFeeKobo)}</dd>
              <dt className="mt-1.5 border-t-2 border-dashed border-line pt-2 font-semibold">
                Total paid
              </dt>
              <dd className="type-num mt-1.5 border-t-2 border-dashed border-line pt-2 text-right text-base">
                {formatPrice(order.totalKobo)}
              </dd>
            </>
          ) : (
            <>
              <dt className="text-ink-muted">Seller fee</dt>
              <dd className="type-num text-right">−{formatPrice(order.sellerFeeKobo)}</dd>
              <dt className="mt-1.5 border-t-2 border-dashed border-line pt-2 font-semibold">
                You receive
              </dt>
              <dd className="type-num mt-1.5 border-t-2 border-dashed border-line pt-2 text-right text-base">
                {formatPrice(order.sellerPayoutKobo)}
              </dd>
            </>
          )}
        </dl>
      </section>

      <FormError message={error} />
      <Link
        href={buyer ? '/account/orders' : '/account/listings'}
        className="inline-flex items-center gap-1.5 self-start text-sm text-ink-muted hover:text-ink"
      >
        <Icon name="arrow-left" size={16} />
        {buyer ? 'All your orders' : 'All your listings'}
      </Link>
    </div>
  );
}

function StatusPanel({ order }: { order: OrderDto }) {
  const buyer = order.role === 'buyer';
  const panel = (
    tone: 'info' | 'success' | 'warning' | 'danger',
    title: string,
    body: string,
    icon?: 'clock' | 'shield-check' | 'x',
  ) => (
    <Notice tone={tone} title={title} icon={icon}>
      {body}
    </Notice>
  );
  switch (order.status) {
    case 'awaiting_payment':
      return panel(
        'info',
        buyer ? 'Waiting for your payment' : 'A buyer is paying',
        buyer
          ? `We're holding these tickets for you until ${order.expiresAt ? formatShortDate(order.expiresAt) : 'shortly'}. This page updates when your payment arrives.`
          : 'The listing is reserved while they pay.',
        'clock',
      );
    case 'paid':
      if (order.dispute?.status === 'open') {
        return panel(
          'warning',
          buyer ? 'Problem reported' : 'Payout on hold',
          buyer
            ? "We're holding the seller's payout while we look into it. If we decide for you, you get the full amount back."
            : 'The buyer reported a problem with these tickets. Reply below; you are paid if we decide the sale stands.',
        );
      }
      return panel(
        'success',
        buyer ? 'Paid. Your tickets are below.' : 'Sold',
        buyer
          ? `Your money is held until after the event. The seller is paid ${order.releaseAt ? `after ${formatShortDate(order.releaseAt)}` : 'after the event'}.`
          : `You'll be paid ${order.releaseAt ? `after ${formatShortDate(order.releaseAt)}` : 'after the event'}, to your default bank account.`,
      );
    case 'completed':
      return panel(
        'success',
        'Completed',
        buyer ? 'Enjoy the event!' : 'Your earnings have been sent to your bank account.',
      );
    case 'refunded':
      return panel(
        'info',
        'Refunded',
        buyer
          ? 'We refunded the full amount to where you paid from: your card or bank account, or your Resell wallet.'
          : 'We decided the dispute for the buyer and refunded them. This sale earns you nothing.',
      );
    case 'cancelled':
      return panel(
        'info',
        'Cancelled',
        buyer
          ? "This order wasn't paid. If money left your account, it will be added to your Resell wallet."
          : 'The buyer did not pay. Your listing is available again.',
        'x',
      );
  }
}
