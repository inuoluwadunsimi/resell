'use client';

import type { DisputeOutcome } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function ResolveDispute({ disputeId }: { disputeId: string }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(outcome: DisputeOutcome) {
    const question =
      outcome === 'refund_buyer'
        ? 'Refund the buyer in full? This cannot be undone.'
        : 'Let the sale stand and pay the seller? This cannot be undone.';
    if (!window.confirm(question)) return;
    setBusy(true);
    setError(null);
    try {
      await post(`/admin/disputes/${disputeId}/resolve`, { outcome, note });
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-zinc-900 p-4">
      <h2 className="font-semibold">Decide</h2>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        placeholder="Reason, shown to buyer and seller"
        aria-label="Decision note"
        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-900"
      />
      <FormError message={error} />
      <div className="flex flex-col gap-2">
        <Button disabled={busy || note.trim().length < 5} onClick={() => decide('refund_buyer')}>
          Refund the buyer
        </Button>
        <Button
          variant="secondary"
          disabled={busy || note.trim().length < 5}
          onClick={() => decide('release_seller')}
        >
          Release to the seller
        </Button>
      </div>
    </section>
  );
}
