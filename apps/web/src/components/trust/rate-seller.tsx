'use client';

import { RATING_COMMENT_MAX } from '@resell/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Textarea } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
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
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4"
    >
      <h2 className="type-display-sm">How was the seller?</h2>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={score === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            onClick={() => setScore(n)}
            className={`grid size-11 place-items-center rounded-lg ${n <= score ? 'text-flood-text' : 'text-line-control'} hover:text-flood-text`}
          >
            <Icon name="star" size={30} filled={n <= score} />
          </button>
        ))}
      </div>
      <Field label="Comment (optional)" hint="Other buyers will see this on the seller's profile.">
        {(id, aria) => (
          <Textarea
            id={id}
            {...aria}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={RATING_COMMENT_MAX}
            rows={2}
          />
        )}
      </Field>
      <FormError message={error} />
      <div>
        <Button type="submit" loading={busy}>
          Submit rating
        </Button>
      </div>
    </form>
  );
}
