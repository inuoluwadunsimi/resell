import type { AdminPaymentDto, AdminPayoutDto, AdminRefundDto } from '@resell/shared';
import { Suspense } from 'react';
import { ReviewButtons } from '@/components/admin/review-buttons';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { formatPrice, formatShortDate } from '@/lib/format';

const card =
  'flex flex-col gap-2 rounded-xl border border-zinc-200 p-4 text-sm sm:flex-row sm:justify-between';

async function Money() {
  await requireAdmin('/admin/money');
  const [refunds, payouts, payments] = await Promise.all([
    serverApi<AdminRefundDto[]>('/admin/refunds'),
    serverApi<AdminPayoutDto[]>('/admin/payouts'),
    serverApi<AdminPaymentDto[]>('/admin/payments'),
  ]);
  return (
    <>
      <p className="text-sm text-zinc-600">
        Check the Paystack dashboard before acting. <strong>Retry</strong> asks Paystack again (it
        first checks whether an earlier attempt went through). <strong>Send to wallet</strong> gives
        up on Paystack and credits the user: only when Paystack confirms the refund or transfer did
        not and will not go through.
      </p>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Refunds ({refunds.length})</h2>
        {refunds.map((r) => (
          <div key={r.id} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(r.amountKobo)} to {r.userName ?? r.userId.slice(0, 8)}
              </p>
              <p className="text-zinc-600">{r.reason}</p>
              <p className="text-rose-700">{r.failureReason}</p>
              <p className="font-mono text-xs text-zinc-400">
                {r.reference} · payment {r.paymentReference} · {r.attempts} attempts ·{' '}
                {formatShortDate(r.createdAt)}
              </p>
            </div>
            <ReviewButtons path={`/admin/refunds/${r.id}/review`} />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Payouts ({payouts.length})</h2>
        {payouts.map((p) => (
          <div key={p.id} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(p.amountKobo)} {p.reason} to {p.userName ?? p.userId.slice(0, 8)}
              </p>
              <p className="text-zinc-600">{p.bank}</p>
              <p className="text-rose-700">{p.failureReason}</p>
              <p className="font-mono text-xs text-zinc-400">
                {p.reference} · {p.attempts} attempts · {formatShortDate(p.createdAt)}
              </p>
            </div>
            <ReviewButtons path={`/admin/payouts/${p.id}/review`} />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Payments ({payments.length})</h2>
        <p className="text-sm text-zinc-600">
          Money Paystack reports that doesn&apos;t match what we expected. Nothing was credited;
          settle it on the Paystack dashboard (refund the customer).
        </p>
        {payments.map((p) => (
          <div key={p.reference} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(p.amountKobo)} {p.purpose} by {p.userName ?? p.userId.slice(0, 8)}
              </p>
              <p className="text-rose-700">{p.failureReason}</p>
              <p className="font-mono text-xs text-zinc-400">
                {p.reference} · {formatShortDate(p.createdAt)}
              </p>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

export default function AdminMoney() {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Money needing review</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Money />
      </Suspense>
    </>
  );
}
