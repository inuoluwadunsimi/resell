'use client';

import { updateProfileSchema, type UserDto } from '@resell/shared';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { patch } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function ProfileForm({
  initialName,
  submitLabel = 'Save',
  redirectTo,
}: {
  initialName: string;
  submitLabel?: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = updateProfileSchema.safeParse({ displayName: name });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check your name');
      return;
    }
    setStatus('saving');
    try {
      await patch<UserDto>('/me', parsed.data);
      if (redirectTo) {
        router.replace(redirectTo);
      } else {
        setStatus('saved');
      }
      router.refresh();
    } catch (err) {
      setError(messageOf(err));
      setStatus('idle');
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      <Field label="Display name" hint="Shown to buyers and sellers you trade with." error={error}>
        {(id) => (
          <Input
            id={id}
            value={name}
            autoComplete="name"
            maxLength={50}
            onChange={(e) => {
              setName(e.target.value);
              setStatus('idle');
            }}
          />
        )}
      </Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={status === 'saving'}>
          {status === 'saving' ? 'Saving…' : submitLabel}
        </Button>
        {status === 'saved' ? <span className="text-sm text-emerald-700">Saved</span> : null}
      </div>
    </form>
  );
}
