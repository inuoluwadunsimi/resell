'use client';

import {
  DISPUTE_ATTACHMENT_TYPES,
  DISPUTE_MESSAGE_MAX,
  DISPUTE_REASON_LABELS,
  DISPUTE_REASONS,
  type DisputeDto,
  type DisputeReason,
} from '@resell/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { controlClass, Field, FormError, Select } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { Icon } from '@/components/ui/icon';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate } from '@/lib/format';

const PARTY_LABEL = { buyer: 'Buyer', seller: 'Seller', admin: 'Resell support' } as const;
const textarea = `${controlClass} min-h-24 py-2.5`;

/** The buyer's "report a problem" form. */
export function OpenDisputeForm({
  orderId,
  onOpened,
}: {
  orderId: string;
  onOpened: (d: DisputeDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<DisputeReason>('not_admitted');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="flex flex-col gap-1 rounded-xl border border-line p-4">
        <p className="text-sm text-ink-muted">
          Problem with these tickets? Tell us before the seller is paid and we&apos;ll hold their
          payout while we look into it.
        </p>
        <div>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Report a problem
          </Button>
        </div>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onOpened(await post<DisputeDto>(`/orders/${orderId}/dispute`, { reason, message }));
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
      <h2 className="type-display-sm">Report a problem</h2>
      <Field label="What went wrong?">
        {(id) => (
          <Select
            id={id}
            value={reason}
            onChange={(e) => setReason(e.target.value as DisputeReason)}
          >
            {DISPUTE_REASONS.map((r) => (
              <option key={r} value={r}>
                {DISPUTE_REASON_LABELS[r]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Tell us what happened" hint="You can add photos once the report is open.">
        {(id) => (
          <textarea
            id={id}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            maxLength={DISPUTE_MESSAGE_MAX}
            required
            className={textarea}
          />
        )}
      </Field>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Send report
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A dispute's conversation and reply box, for the buyer, the seller or an admin. */
export function DisputeThread({
  orderId,
  initial,
  onChange,
}: {
  orderId: string;
  initial?: DisputeDto | null;
  onChange?: (d: DisputeDto) => void;
}) {
  const [dispute, setDispute] = useState<DisputeDto | null>(initial ?? null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initial) return;
    api<DisputeDto>(`/orders/${orderId}/dispute`)
      .then(setDispute)
      .catch((err: unknown) => setError(messageOf(err)));
  }, [orderId, initial]);

  if (!dispute) {
    return error ? (
      <FormError message={error} />
    ) : (
      <div className="h-32 animate-pulse rounded-xl bg-surface-raised" />
    );
  }
  const open = dispute.status === 'open';
  const canPost = open || dispute.viewerParty === 'admin';

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('message', message);
      const file = fileRef.current?.files?.[0];
      if (file) form.append('file', file);
      const next = await api<DisputeDto>(`/orders/${orderId}/dispute/messages`, {
        method: 'POST',
        body: form,
      });
      setDispute(next);
      onChange?.(next);
      setMessage('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-col gap-1">
        <h2 className="type-display-sm">{open ? 'Problem reported' : 'Problem resolved'}</h2>
        <p className="text-sm text-ink-muted">
          {DISPUTE_REASON_LABELS[dispute.reason]}.{' '}
          {open
            ? dispute.viewerParty === 'seller'
              ? 'The buyer reported a problem. Your payout is on hold until we decide; reply with anything that helps.'
              : dispute.viewerParty === 'buyer'
                ? "The seller's payout is on hold. Our team will review and reply here."
                : 'Escrow is held until you decide.'
            : dispute.outcome === 'refund_buyer'
              ? 'Decided for the buyer: the full amount was refunded to where it was paid from.'
              : 'Decided for the seller: the sale stands.'}
        </p>
      </div>

      <ol className="flex flex-col gap-2">
        {dispute.messages.map((m) => (
          <li
            key={m.id}
            className={`rounded-lg px-3 py-2 text-sm text-ink ${
              m.party === 'admin'
                ? 'bg-surface-raised ring-1 ring-pulse'
                : m.mine
                  ? 'ml-8 bg-pulse-tint'
                  : 'mr-8 bg-surface-raised'
            }`}
          >
            <p className="mb-0.5 text-xs text-ink-muted">
              {m.mine ? 'You' : PARTY_LABEL[m.party]} · {formatEventDate(m.createdAt)}
            </p>
            <p className="whitespace-pre-line">{m.body}</p>
            {m.attachment ? (
              <a
                href={`/api/orders/${orderId}/dispute/messages/${m.id}/attachment`}
                className="link mt-1 inline-flex items-center gap-1"
              >
                <Icon name="paperclip" size={14} /> {m.attachment.name}
              </a>
            ) : null}
          </li>
        ))}
      </ol>

      {canPost ? (
        <form onSubmit={send} className="flex flex-col gap-2">
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            maxLength={DISPUTE_MESSAGE_MAX}
            required
            placeholder="Write a reply"
            aria-label="Reply"
            className={textarea}
          />
          <input
            ref={fileRef}
            type="file"
            accept={DISPUTE_ATTACHMENT_TYPES.join(',')}
            className="text-sm"
            aria-label="Attach a photo or PDF"
          />
          <FormError message={error} />
          <div>
            <Button type="submit" disabled={busy || !message.trim()}>
              Send
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
