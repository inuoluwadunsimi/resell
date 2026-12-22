'use client';

import type { ReviewAction } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function ReviewButtons({ path }: { path: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, dialog] = useConfirm(messageOf);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await post(path, { action: 'retry' satisfies ReviewAction['action'] });
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      {dialog}
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" loading={busy} onClick={retry}>
          Retry
        </Button>
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          onClick={() =>
            confirm({
              title: "Credit the user's wallet?",
              body: 'Only do this if Paystack confirms the transfer did not and will not go through.',
              confirmLabel: 'Send to wallet',
              tone: 'danger',
              action: async () => {
                await post(path, { action: 'to_wallet' satisfies ReviewAction['action'] });
                router.refresh();
              },
            })
          }
        >
          Send to wallet
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}
