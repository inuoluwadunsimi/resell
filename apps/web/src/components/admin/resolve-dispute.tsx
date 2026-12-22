'use client';

import type { DisputeOutcome } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Field, Textarea } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function ResolveDispute({ disputeId }: { disputeId: string }) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [confirm, dialog] = useConfirm(messageOf);
  const ready = note.trim().length >= 5;

  function decide(outcome: DisputeOutcome) {
    const refund = outcome === 'refund_buyer';
    confirm({
      title: refund ? 'Refund the buyer in full?' : 'Let the sale stand?',
      body: refund
        ? 'The buyer gets everything back and the seller is not paid. This cannot be undone.'
        : 'The seller is paid as normal and the dispute closes. This cannot be undone.',
      confirmLabel: refund ? 'Refund the buyer' : 'Pay the seller',
      tone: refund ? 'danger' : 'pulse',
      action: async () => {
        await post(`/admin/disputes/${disputeId}/resolve`, { outcome, note });
        router.refresh();
      },
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-pulse bg-surface p-4">
      {dialog}
      <h2 className="type-display-sm">Decide</h2>
      <Field label="Reason" hint="Shown to the buyer and the seller. At least 5 characters.">
        {(id, aria) => (
          <Textarea
            id={id}
            {...aria}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
        )}
      </Field>
      <div className="flex flex-col gap-2">
        <Button variant="danger" disabled={!ready} onClick={() => decide('refund_buyer')}>
          Refund the buyer
        </Button>
        <Button variant="secondary" disabled={!ready} onClick={() => decide('release_seller')}>
          Release to the seller
        </Button>
      </div>
    </section>
  );
}
