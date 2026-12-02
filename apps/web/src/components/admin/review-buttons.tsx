'use client';

import type { ReviewAction } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function ReviewButtons({ path }: { path: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: ReviewAction['action']) {
    if (
      action === 'to_wallet' &&
      !window.confirm(
        "Credit the user's wallet? Only if Paystack confirms this did not and will not go through.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await post(path, { action });
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => act('retry')}>
          Retry
        </Button>
        <Button variant="danger" disabled={busy} onClick={() => act('to_wallet')}>
          Send to wallet
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}
