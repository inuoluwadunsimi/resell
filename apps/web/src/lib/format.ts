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
