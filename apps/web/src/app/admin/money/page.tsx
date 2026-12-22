import type { AdminPaymentDto, AdminPayoutDto, AdminRefundDto } from '@resell/shared';
import { Suspense } from 'react';
import { ReviewButtons } from '@/components/admin/review-buttons';
import { requireAdmin, serverApi } from '@/lib/api/server';
import { formatPrice, formatShortDate } from '@/lib/format';

const card =
  'flex flex-col gap-2 rounded-xl border border-line p-4 text-sm sm:flex-row sm:justify-between';

async function Money() {
  await requireAdmin('/admin/money');
  const [refunds, payouts, payments] = await Promise.all([
    serverApi<AdminRefundDto[]>('/admin/refunds'),
    serverApi<AdminPayoutDto[]>('/admin/payouts'),
    serverApi<AdminPaymentDto[]>('/admin/payments'),
  ]);
  return (
    <>
      <p className="text-sm text-ink-muted">
        Check the Paystack dashboard before acting. <strong>Retry</strong> asks Paystack again (it
        first checks whether an earlier attempt went through). <strong>Send to wallet</strong> gives
        up on Paystack and credits the user: only when Paystack confirms the refund or transfer did
        not and will not go through.
      </p>

      <section className="flex flex-col gap-2">
        <h2 className="type-display-sm">Refunds ({refunds.length})</h2>
        {refunds.map((r) => (
          <div key={r.id} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(r.amountKobo)} to {r.userName ?? r.userId.slice(0, 8)}
              </p>
              <p className="text-ink-muted">{r.reason}</p>
              <p className="text-danger">{r.failureReason}</p>
              <p className="font-mono text-xs text-ink-muted">
                {r.reference} · payment {r.paymentReference} · {r.attempts} attempts ·{' '}
                {formatShortDate(r.createdAt)}
              </p>
            </div>
            <ReviewButtons path={`/admin/refunds/${r.id}/review`} />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="type-display-sm">Payouts ({payouts.length})</h2>
        {payouts.map((p) => (
          <div key={p.id} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(p.amountKobo)} {p.reason} to {p.userName ?? p.userId.slice(0, 8)}
              </p>
              <p className="text-ink-muted">{p.bank}</p>
              <p className="text-danger">{p.failureReason}</p>
              <p className="font-mono text-xs text-ink-muted">
                {p.reference} · {p.attempts} attempts · {formatShortDate(p.createdAt)}
              </p>
            </div>
            <ReviewButtons path={`/admin/payouts/${p.id}/review`} />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="type-display-sm">Payments ({payments.length})</h2>
        <p className="text-sm text-ink-muted">
          Money Paystack reports that doesn&apos;t match what we expected. Nothing was credited;
          settle it on the Paystack dashboard (refund the customer).
        </p>
        {payments.map((p) => (
          <div key={p.reference} className={card}>
            <div>
              <p className="font-medium">
                {formatPrice(p.amountKobo)} {p.purpose} by {p.userName ?? p.userId.slice(0, 8)}
              </p>
              <p className="text-danger">{p.failureReason}</p>
              <p className="font-mono text-xs text-ink-muted">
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
      <h1 className="type-display-md">Money needing review</h1>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-raised" />}>
        <Money />
      </Suspense>
    </>
  );
}
