import { formatNaira } from '@resell/shared';

const TZ = 'Africa/Lagos';

export const formatPrice = (kobo: number | null | undefined) =>
  kobo == null ? '—' : formatNaira(kobo);

export function formatEventDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat('en-NG', { timeZone: TZ, day: 'numeric', month: 'short' }).format(
    new Date(iso),
  );
}

/** `<input type="datetime-local">` value <-> ISO. Nigeria is UTC+1 all year (no DST). */
export const lagosLocalToIso = (local: string) => (local ? `${local}:00+01:00` : '');
export function isoToLagosLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

export const categoryLabel: Record<string, string> = {
  concert: 'Concert',
  festival: 'Festival',
  comedy: 'Comedy',
  sports: 'Sports',
  theatre: 'Theatre',
  conference: 'Conference',
  party: 'Party',
  other: 'Other',
};

function lagosParts(iso: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return {
    weekday: get('weekday'),
    day: get('day'),
    month: get('month'),
    hour: get('hour'),
    minute: get('minute'),
    period: get('dayPeriod').toLowerCase().replace(/\./g, ''),
  };
}

/** House style: "Sat 16 Jan · 8pm" (minutes only when not on the hour), Lagos time. */
export function formatWhen(iso: string): string {
  const p = lagosParts(iso);
  const time = `${p.hour}${p.minute === '00' ? '' : `:${p.minute}`}${p.period}`;
  return `${p.weekday} ${p.day} ${p.month} · ${time}`;
}

/** Day number and uppercase month for the poster date chip. */
export function dateChip(iso: string): { day: string; month: string } {
  const p = lagosParts(iso);
  return { day: p.day, month: p.month.toUpperCase() };
}
