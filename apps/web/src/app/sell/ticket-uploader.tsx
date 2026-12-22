'use client';

import { TICKET_CONTENT_TYPES, TICKET_FILE_MAX_BYTES, type SellerListingDto } from '@resell/shared';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { FormError } from '@/components/ui/field';
import { del, post, upload } from '@/lib/api/client';
import { ApiError, messageOf } from '@/lib/api/errors';

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function TicketUploader({
  listing,
  onChange,
  onPublished,
  onEdit,
}: {
  listing: SellerListingDto;
  onChange: (l: SellerListingDto) => void;
  onPublished: (l: SellerListingDto) => void;
  onEdit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const remaining = listing.ticketCount - listing.tickets.length;

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    let current = listing;
    for (const file of Array.from(files).slice(0, remaining)) {
      if (file.size > TICKET_FILE_MAX_BYTES) {
        setError({ message: `${file.name} is larger than 10 MB` });
        continue;
      }
      setBusy(`Checking ${file.name}…`);
      try {
        current = await upload<SellerListingDto>(`/listings/${listing.id}/tickets`, file);
        onChange(current);
      } catch (err) {
        setError({
          message: `${file.name}: ${messageOf(err)}`,
          code: err instanceof ApiError ? err.code : undefined,
        });
      }
    }
    setBusy(null);
    if (input.current) input.current.value = '';
  }

  async function remove(assetId: string) {
    setBusy('Removing…');
    try {
      onChange(
        await del(`/listings/${listing.id}/tickets/${assetId}`).then(() => ({
          ...listing,
          tickets: listing.tickets.filter((t) => t.id !== assetId),
        })),
      );
    } catch (err) {
      setError({ message: messageOf(err) });
    } finally {
      setBusy(null);
    }
  }

  async function publish() {
    setError(null);
    setBusy('Publishing…');
    try {
      onPublished(await post<SellerListingDto>(`/listings/${listing.id}/publish`));
    } catch (err) {
      setError({ message: messageOf(err), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="type-display-sm">Upload your ticket{listing.ticketCount > 1 ? 's' : ''}</h2>
        <p className="text-sm text-ink-muted">
          One file per ticket: the PDF or a clear screenshot with the QR code. Files stay private
          until a buyer pays. We check each barcode so a ticket can&apos;t be sold twice.
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {listing.tickets.map((t, i) => (
          <li
            key={t.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 text-sm"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold">
                Ticket {i + 1} · {t.contentType === 'application/pdf' ? 'PDF' : 'Image'} ·{' '}
                {kb(t.sizeBytes)}
              </span>
              {t.barcodeDetected ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <Icon name="check" size={14} /> Barcode found
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-flood-text">
                  <Icon name="alert" size={14} /> No barcode found
                </span>
              )}
            </span>
            <Button variant="danger" size="sm" disabled={!!busy} onClick={() => remove(t.id)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>

      {remaining > 0 ? (
        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-line-control p-6 text-center text-sm hover:bg-surface focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <Icon name="upload" size={24} className="text-pulse-text" />
          <span className="font-semibold">
            Add {remaining} ticket file{remaining === 1 ? '' : 's'}
          </span>
          <span className="text-ink-muted">PDF, PNG, JPEG or WebP · up to 10 MB each</span>
          <input
            ref={input}
            type="file"
            className="sr-only"
            accept={TICKET_CONTENT_TYPES.join(',')}
            multiple={remaining > 1}
            disabled={!!busy}
            onChange={(e) => onFiles(e.target.files)}
          />
        </label>
      ) : null}

      {busy ? <p className="text-sm text-ink-muted">{busy}</p> : null}
      {error ? (
        <div className="flex flex-col gap-2">
          <FormError message={error.message} />
          {error.code === 'payout_account_required' ? (
            <Link href="/account" className="text-sm link font-semibold">
              Add a payout account
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button onClick={publish} disabled={!!busy || remaining > 0}>
          Publish listing
        </Button>
        <Button variant="ghost" onClick={onEdit} disabled={!!busy}>
          Edit details
        </Button>
      </div>
    </div>
  );
}
