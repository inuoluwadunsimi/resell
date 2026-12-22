'use client';

import { useEffect } from 'react';
import { Button, ButtonLink } from '@/components/ui/button';

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-start gap-4 px-4 py-20">
      <span className="type-eyebrow">Something broke</span>
      <h1 className="type-display-md">That didn&apos;t load</h1>
      <p className="text-ink-muted">
        It&apos;s on our side, not yours. Try again, and if it keeps happening, come back in a few
        minutes. Any money you&apos;ve paid is safe.
      </p>
      <div className="mt-2 flex gap-2">
        <Button onClick={() => retry()}>Try again</Button>
        <ButtonLink href="/" variant="ghost">
          Go home
        </ButtonLink>
      </div>
    </main>
  );
}
