'use client';

import { RATING_COMMENT_MAX } from '@resell/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormError } from '@/components/ui/field';
import { post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';

export function RateSeller({ orderId, onRated }: { orderId: string; onRated: () => void }) {
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!score) return setError('Pick 1 to 5 stars');
    setBusy(true);
    setError(null);
    try {
      await post(`/orders/${orderId}/rating`, { score, comment: comment.trim() || undefined });
      onRated();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4">
      <h2 className="text-lg font-semibold">How was the seller?</h2>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={score === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            onClick={() => setScore(n)}
            className={`text-3xl leading-none ${n <= score ? 'text-amber-500' : 'text-zinc-300'} hover:text-amber-400`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={RATING_COMMENT_MAX}
        rows={2}
        placeholder="Anything other buyers should know? (optional)"
        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-base outline-none focus:border-zinc-900"
      />
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={busy}>
          Submit rating
        </Button>
      </div>
    </form>
  );
}
