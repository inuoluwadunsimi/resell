'use client';

import type { AdminUserDto } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function UserActions({ user }: { user: AdminUserDto }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await post(`/admin/users/${user.id}/${path}`, body);
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function suspend() {
    const reason = window.prompt(
      'Why suspend this user? They are signed out, their listings come down and bidders are refunded. Unreleased sales stay in escrow.',
    );
    if (reason?.trim()) void run('suspend', { reason: reason.trim() });
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      {user.status === 'active' ? (
        <Button variant="danger" disabled={busy} onClick={suspend}>
          Suspend
        </Button>
      ) : (
        <Button variant="secondary" disabled={busy} onClick={() => run('reinstate')}>
          Reinstate
        </Button>
      )}
      <FormError message={error} />
    </div>
  );
}
