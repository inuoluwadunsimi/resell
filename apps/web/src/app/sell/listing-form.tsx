'use client';

import {
  MAX_TICKETS_PER_LISTING,
  computeFees,
  listingInputSchema,
  nairaToKobo,
  type EventDto,
  type ListingType,
  type SellerListingDto,
} from '@resell/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { post, put } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate, formatPrice, isoToLagosLocal, lagosLocalToIso } from '@/lib/format';

const naira = (kobo: number | null | undefined) => (kobo == null ? '' : String(kobo / 100));
const toKobo = (value: string) => (value.trim() === '' ? undefined : nairaToKobo(Number(value)));

export function ListingForm({
  event,
  existing,
  onSaved,
  onChangeEvent,
}: {
  event: EventDto;
  existing?: SellerListingDto;
  onSaved: (listing: SellerListingDto) => void;
  onChangeEvent: () => void;
}) {
  const [type, setType] = useState<ListingType>(existing?.type ?? 'fixed');
  const [f, setF] = useState({
    ticketCount: String(existing?.ticketCount ?? 1),
    ticketType: existing?.ticketType ?? '',
    seatInfo: existing?.seatInfo ?? '',
    faceValue: naira(existing?.faceValueKobo),
    description: existing?.description ?? '',
    price: naira(existing?.priceKobo),
    startPrice: naira(existing?.startPriceKobo),
    reservePrice: naira(existing?.reservePriceKobo),
    minIncrement: naira(existing?.minIncrementKobo) || '1000',
    auctionEndsAt: isoToLagosLocal(existing?.auctionEndsAt),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  const askKobo = toKobo(type === 'fixed' ? f.price : f.startPrice);
  const fees = askKobo && askKobo > 0 ? computeFees(askKobo) : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const common = {
      eventId: event.id,
      ticketCount: Number(f.ticketCount),
      ticketType: f.ticketType,
      seatInfo: f.seatInfo || undefined,
      faceValueKobo: toKobo(f.faceValue),
      description: f.description || undefined,
    };
    const input =
      type === 'fixed'
        ? { ...common, type, priceKobo: toKobo(f.price) }
        : {
            ...common,
            type,
            startPriceKobo: toKobo(f.startPrice),
            reservePriceKobo: toKobo(f.reservePrice),
            minIncrementKobo: toKobo(f.minIncrement),
            auctionEndsAt: lagosLocalToIso(f.auctionEndsAt),
          };
    const parsed = listingInputSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(
        issue
          ? `${issue.path.join('.') ? `${labelFor(String(issue.path[0]))}: ` : ''}${issue.message}`
          : 'Check the form',
      );
      return;
    }
    setBusy(true);
    try {
      onSaved(
        existing
          ? await put<SellerListingDto>(`/listings/${existing.id}`, parsed.data)
          : await post<SellerListingDto>('/listings', parsed.data),
      );
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      <div className="flex items-start justify-between gap-3 rounded-xl bg-zinc-50 p-3 text-sm">
        <div>
          <p className="font-medium">{event.name}</p>
          <p className="text-zinc-600">
            {formatEventDate(event.startsAt)} · {event.venue}
          </p>
        </div>
        {!existing ? (
          <button
            type="button"
            className="shrink-0 underline underline-offset-4"
            onClick={onChangeEvent}
          >
            Change
          </button>
        ) : null}
      </div>

      <div
        role="tablist"
        className="grid grid-cols-2 rounded-lg bg-zinc-100 p-1 text-sm font-medium"
      >
        {(['fixed', 'auction'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={type === value}
            onClick={() => setType(value)}
            className={`rounded-md py-2 ${type === value ? 'bg-white shadow-sm' : 'text-zinc-600'}`}
          >
            {value === 'fixed' ? 'Fixed price' : 'Auction'}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Number of tickets" hint="Sold together as one listing">
          {(id) => (
            <Select id={id} value={f.ticketCount} onChange={set('ticketCount')}>
              {Array.from({ length: MAX_TICKETS_PER_LISTING }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Ticket type">
          {(id) => (
            <Input
              id={id}
              value={f.ticketType}
              onChange={set('ticketType')}
              placeholder="Regular, VIP, Table…"
            />
          )}
        </Field>
        <Field label="Seat / section (optional)">
          {(id) => (
            <Input
              id={id}
              value={f.seatInfo}
              onChange={set('seatInfo')}
              placeholder="e.g. Row F, seats 11–12"
            />
          )}
        </Field>
        <Field label="Face value per ticket, ₦ (optional)">
          {(id) => (
            <Input id={id} inputMode="decimal" value={f.faceValue} onChange={set('faceValue')} />
          )}
        </Field>
      </div>

      {type === 'fixed' ? (
        <Field label="Your price for the listing, ₦">
          {(id) => (
            <Input
              id={id}
              inputMode="decimal"
              value={f.price}
              onChange={set('price')}
              placeholder="25000"
            />
          )}
        </Field>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starting bid, ₦">
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={f.startPrice}
                onChange={set('startPrice')}
              />
            )}
          </Field>
          <Field label="Reserve price, ₦ (optional)" hint="Hidden. Won't sell below this.">
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={f.reservePrice}
                onChange={set('reservePrice')}
              />
            )}
          </Field>
          <Field label="Minimum bid increment, ₦">
            {(id) => (
              <Input
                id={id}
                inputMode="decimal"
                value={f.minIncrement}
                onChange={set('minIncrement')}
              />
            )}
          </Field>
          <Field label="Auction ends (Lagos time)" hint="At least 1 hour before the event">
            {(id) => (
              <Input
                id={id}
                type="datetime-local"
                value={f.auctionEndsAt}
                onChange={set('auctionEndsAt')}
              />
            )}
          </Field>
        </div>
      )}

      {fees ? (
        <p className="text-sm text-zinc-600">
          {type === 'auction' ? 'At the starting bid, you' : 'You'} receive{' '}
          <span className="font-semibold text-zinc-900">{formatPrice(fees.sellerPayout)}</span>{' '}
          after a 5% fee, paid out after the event.
        </p>
      ) : null}

      <Field label="Notes for buyers (optional)">
        {(id) => (
          <textarea
            id={id}
            value={f.description}
            onChange={set('description')}
            rows={3}
            maxLength={1000}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-base outline-none focus:border-zinc-900"
          />
        )}
      </Field>

      <FormError message={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save and continue'}
      </Button>
    </form>
  );
}

function labelFor(field: string): string {
  const labels: Record<string, string> = {
    ticketType: 'Ticket type',
    priceKobo: 'Price',
    startPriceKobo: 'Starting bid',
    reservePriceKobo: 'Reserve price',
    minIncrementKobo: 'Bid increment',
    auctionEndsAt: 'Auction end',
    faceValueKobo: 'Face value',
  };
  return labels[field] ?? field;
}
