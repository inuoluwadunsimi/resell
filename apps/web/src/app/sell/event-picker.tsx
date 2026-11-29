'use client';

import {
  EVENT_CATEGORIES,
  createEventSchema,
  importEventSchema,
  type EventDto,
  type EventSummaryDto,
  type ImportedEventDto,
} from '@resell/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { categoryLabel, formatEventDate, isoToLagosLocal, lagosLocalToIso } from '@/lib/format';

export function EventPicker({ onPick }: { onPick: (event: EventDto) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<EventSummaryDto[] | null>(null);
  /** false: picking; true: manual entry; an import: prefilled entry. */
  const [creating, setCreating] = useState<ImportedEventDto | boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [importing, setImporting] = useState(false);
  const [found, setFound] = useState<EventDto | null>(null);

  async function onImport(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFound(null);
    const parsed = importEventSchema.safeParse({ url: link });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Paste a link to the event page');
      return;
    }
    setImporting(true);
    try {
      const imported = await post<ImportedEventDto>('/events/import', parsed.data);
      if (imported.existingEvent) setFound(imported.existingEvent);
      else setCreating(imported);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      return;
    }
    const id = setTimeout(() => {
      api<{ items: EventSummaryDto[] }>(
        `/events/lookup?${new URLSearchParams({ q: term, limit: '8' })}`,
      )
        .then((r) => setResults(r.items))
        .catch((e: unknown) => setError(messageOf(e)));
    }, 250);
    return () => clearTimeout(id);
  }, [q]);

  if (creating) {
    return (
      <CreateEvent
        initialName={q}
        imported={typeof creating === 'object' ? creating : undefined}
        onCreated={onPick}
        onCancel={() => setCreating(false)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={onImport}
        className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4"
        noValidate
      >
        <Field
          label="Paste the event link"
          hint="From Eventbrite, the organiser's site or another ticketing page. We'll fill in the details."
        >
          {(id) => (
            <div className="flex gap-2">
              <Input
                id={id}
                type="url"
                inputMode="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="https://…"
              />
              <Button type="submit" disabled={importing || !link.trim()} className="shrink-0">
                {importing ? 'Fetching…' : 'Fetch'}
              </Button>
            </div>
          )}
        </Field>
        {found ? (
          <div className="flex flex-col gap-2 rounded-lg bg-emerald-50 p-3 text-sm">
            <p className="text-emerald-900">This event is already on Resell:</p>
            <EventOption event={found} onPick={onPick} />
          </div>
        ) : null}
      </form>

      <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-zinc-400">
        <span className="h-px flex-1 bg-zinc-200" /> or search{' '}
        <span className="h-px flex-1 bg-zinc-200" />
      </div>

      <FormError message={error} />
      <Field label="Which event is your ticket for?" hint="Search by event, artist or venue">
        {(id) => (
          <Input
            id={id}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. Burna Boy Lagos"
          />
        )}
      </Field>
      {results ? (
        <ul className="flex flex-col gap-2">
          {results.map((e) => (
            <li key={e.id}>
              <EventOption event={e} onPick={onPick} />
            </li>
          ))}
          {!results.length ? (
            <li className="text-sm text-zinc-600">No upcoming events match.</li>
          ) : null}
        </ul>
      ) : null}
      <Button variant="secondary" className="self-start" onClick={() => setCreating(true)}>
        Enter the event details myself
      </Button>
    </div>
  );
}

function EventOption({ event, onPick }: { event: EventDto; onPick: (e: EventDto) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPick(event)}
      className="flex w-full flex-col rounded-xl border border-zinc-200 bg-white p-3 text-left hover:border-zinc-900"
    >
      <span className="font-medium">{event.name}</span>
      <span className="text-sm text-zinc-600">
        {formatEventDate(event.startsAt)} · {event.venue}, {event.city}
      </span>
    </button>
  );
}

function CreateEvent({
  initialName,
  imported,
  onCreated,
  onCancel,
}: {
  initialName: string;
  imported?: ImportedEventDto;
  onCreated: (e: EventDto) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    name: imported?.name ?? initialName,
    venue: imported?.venue ?? '',
    city: imported ? (imported.city ?? '') : 'Lagos',
    startsAt: isoToLagosLocal(imported?.startsAt),
    category: imported?.category ?? 'concert',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  const missing = new Set<string>(imported?.missing ?? []);
  const needs = (field: string) =>
    missing.has(field) ? 'Not found on the page. Please add it.' : undefined;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = createEventSchema.safeParse({
      ...form,
      startsAt: lagosLocalToIso(form.startsAt),
      sourceUrl: imported?.sourceUrl,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the event details');
      return;
    }
    setBusy(true);
    try {
      onCreated(await post<EventDto>('/events', parsed.data));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {imported ? (
        <div className="flex items-center gap-3 rounded-lg bg-zinc-50 p-3 text-sm">
          {imported.imageUrl ? (
            <img
              src={imported.imageUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-14 w-14 shrink-0 rounded-md object-cover"
            />
          ) : null}
          <p className="text-zinc-600">
            Filled in from{' '}
            <span className="font-medium text-zinc-900">
              {new URL(imported.sourceUrl).hostname}
            </span>
            . Check the details before continuing.
          </p>
        </div>
      ) : null}
      <Field label="Event name" hint={needs('name')}>
        {(id) => <Input id={id} value={form.name} onChange={set('name')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Venue" hint={needs('venue')}>
          {(id) => <Input id={id} value={form.venue} onChange={set('venue')} />}
        </Field>
        <Field label="City" hint={needs('city')}>
          {(id) => <Input id={id} value={form.city} onChange={set('city')} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts (Lagos time)" hint={needs('startsAt')}>
          {(id) => (
            <Input id={id} type="datetime-local" value={form.startsAt} onChange={set('startsAt')} />
          )}
        </Field>
        <Field label="Category" hint={needs('category')}>
          {(id) => (
            <Select id={id} value={form.category} onChange={set('category')}>
              {EVENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categoryLabel[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <FormError message={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create event'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Back
        </Button>
      </div>
    </form>
  );
}
