import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PaymentStatus } from './payment-status';

export const metadata: Metadata = { title: 'Payment', robots: { index: false } };

export default function PaymentCallbackPage() {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-16 text-center">
      <Suspense fallback={<p className="text-ink-muted">Checking your payment…</p>}>
        <PaymentStatus />
      </Suspense>
    </main>
  );
}
