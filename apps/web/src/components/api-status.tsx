import { healthResponseSchema } from '@resell/shared';
import { serverApi } from '@/lib/api/server';
import { ApiError } from '@/lib/api/errors';

async function getStatus(): Promise<'ok' | 'degraded' | 'offline'> {
  try {
    return healthResponseSchema.parse(await serverApi('/health')).status;
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) return 'degraded';
    return 'offline';
  }
}

const styles = {
  ok: 'bg-emerald-100 text-emerald-800',
  degraded: 'bg-amber-100 text-amber-800',
  offline: 'bg-rose-100 text-rose-800',
} as const;

export async function ApiStatus() {
  const status = await getStatus();
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium ${styles[status]}`}>
      API: {status}
    </span>
  );
}

export function ApiStatusFallback() {
  return (
    <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-500">
      API: checking…
    </span>
  );
}
