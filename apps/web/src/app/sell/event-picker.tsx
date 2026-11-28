'use client';

import {
  EVENT_CATEGORIES,
  createEventSchema,
  type EventDto,
  type EventSummaryDto,
} from '@resell/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { categoryLabel, formatEventDate, lagosLocalToIso } from '@/lib/format';

export function EventPicker({ onPick }: { onPick: (event: EventDto) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<EventSummaryDto[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (creating)
    return <CreateEvent initialName={q} onCreated={onPick} onCancel={() => setCreating(false)} />;

  return (
    <div className="flex flex-col gap-4">
      <Field label="Which event is your ticket for?" hint="Search by event, artist or venue">
        {(id) => (
          <Input
            id={id}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. Burna Boy Lagos"
            autoFocus
          />
        )}
      </Field>
      <FormError message={error} />
      {results ? (
        <ul className="flex flex-col gap-2">
          {results.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onPick(e)}
                className="flex w-full flex-col rounded-xl border border-zinc-200 p-3 text-left hover:border-zinc-900"
              >
                <span className="font-medium">{e.name}</span>
                <span className="text-sm text-zinc-600">
                  {formatEventDate(e.startsAt)} · {e.venue}, {e.city}
                </span>
              </button>
            </li>
          ))}
          {!results.length ? (
            <li className="text-sm text-zinc-600">No upcoming events match.</li>
          ) : null}
        </ul>
      ) : null}
      <Button variant="secondary" className="self-start" onClick={() => setCreating(true)}>
        My event isn&apos;t listed
      </Button>
    </div>
  );
}

function CreateEvent({
  initialName,
  onCreated,
  onCancel,
}: {
  initialName: string;
  onCreated: (e: EventDto) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    name: initialName,
    venue: '',
    city: 'Lagos',
    startsAt: '',
    category: 'concert',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = createEventSchema.safeParse({
      ...form,
      startsAt: lagosLocalToIso(form.startsAt),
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
      <Field label="Event name">
        {(id) => <Input id={id} value={form.name} onChange={set('name')} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Venue">
          {(id) => <Input id={id} value={form.venue} onChange={set('venue')} />}
        </Field>
        <Field label="City">
          {(id) => <Input id={id} value={form.city} onChange={set('city')} />}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts (Lagos time)">
          {(id) => (
            <Input id={id} type="datetime-local" value={form.startsAt} onChange={set('startsAt')} />
          )}
        </Field>
        <Field label="Category">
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
          Back to search
        </Button>
      </div>
    </form>
  );
}
