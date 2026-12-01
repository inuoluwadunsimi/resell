'use client';

import { paymentReferenceSchema, type PaymentDto } from '@resell/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api/client';
import { ApiError } from '@/lib/api/errors';
import { formatPrice } from '@/lib/format';

const POLL_MS = 2_000;
const MAX_POLLS = 30;

type View =
  | { state: 'checking' }
  | { state: 'done'; payment: PaymentDto }
  | { state: 'slow' }
  | { state: 'signed-out' }
  | { state: 'invalid' };

/** Paystack returns here with ?reference=…; we ask the API until the payment settles. */
export function PaymentStatus() {
  const params = useSearchParams();
  const router = useRouter();
  const reference = params.get('reference') ?? params.get('trxref') ?? '';
  const valid = paymentReferenceSchema.safeParse(reference).success;
  const [view, setView] = useState<View>(valid ? { state: 'checking' } : { state: 'invalid' });

  useEffect(() => {
    if (!valid) return;
    let polls = 0;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const check = async () => {
      try {
        const payment = await api<PaymentDto>(`/payments/${reference}`);
        if (cancelled) return;
        // Ticket purchases continue on the order page, which tracks the payment itself.
        if (payment.purpose === 'order' && payment.orderId) {
          return router.replace(`/orders/${payment.orderId}`);
        }
        // Bids continue on the auction page once the payment settles (or we stop waiting).
        if (
          payment.purpose === 'bid' &&
          payment.listingId &&
          (payment.status !== 'pending' || polls >= 5)
        ) {
          return router.replace(`/listings/${payment.listingId}`);
        }
        if (payment.status !== 'pending') return setView({ state: 'done', payment });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401)
          return setView({ state: 'signed-out' });
        if (error instanceof ApiError && error.status === 404) return setView({ state: 'invalid' });
      }
      if (++polls >= MAX_POLLS) return setView({ state: 'slow' });
      timer = setTimeout(check, POLL_MS);
    };
    void check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [reference, valid, router]);

  const back = (
    <Link href="/wallet" className="text-sm font-medium underline underline-offset-4">
      Go to your wallet
    </Link>
  );

  switch (view.state) {
    case 'checking':
      return (
        <>
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-zinc-200 border-t-zinc-900" />
          <p className="text-zinc-600">Confirming your payment with Paystack…</p>
        </>
      );
    case 'slow':
      return (
        <>
          <h1 className="text-xl font-semibold">Still confirming</h1>
          <p className="text-zinc-600">
            Your bank hasn&apos;t confirmed the payment yet. Transfers can take a few minutes. If
            money left your account, your wallet will be credited automatically.
          </p>
          {back}
        </>
      );
    case 'signed-out':
      return (
        <>
          <h1 className="text-xl font-semibold">Sign in to see this payment</h1>
          <Link
            href={`/login?next=${encodeURIComponent(`/payments/callback?reference=${reference}`)}`}
            className="text-sm font-medium underline underline-offset-4"
          >
            Sign in
          </Link>
        </>
      );
    case 'invalid':
      return (
        <>
          <h1 className="text-xl font-semibold">We couldn&apos;t find that payment</h1>
          {back}
        </>
      );
    case 'done': {
      const { payment } = view;
      if (payment.status === 'succeeded') {
        return (
          <>
            <h1 className="text-xl font-semibold text-emerald-800">Payment received</h1>
            <p className="text-zinc-600">
              {formatPrice(payment.amountKobo)} has been added to your wallet.
            </p>
            {back}
          </>
        );
      }
      if (payment.status === 'needs_review') {
        return (
          <>
            <h1 className="text-xl font-semibold">We&apos;re checking this payment</h1>
            <p className="text-zinc-600">
              Something didn&apos;t match, so our team is reviewing it. You don&apos;t need to pay
              again.
            </p>
            {back}
          </>
        );
      }
      return (
        <>
          <h1 className="text-xl font-semibold">Payment not completed</h1>
          <p className="text-zinc-600">
            The payment didn&apos;t go through. If your bank debited you, it will reverse the
            charge. You can try again.
          </p>
          {back}
        </>
      );
    }
  }
}
