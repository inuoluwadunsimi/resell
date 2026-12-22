import { healthResponseSchema } from '@resell/shared';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ApiError } from '@/lib/api/errors';
import { serverApi } from '@/lib/api/server';

async function getStatus(): Promise<'ok' | 'degraded' | 'offline'> {
  try {
    return healthResponseSchema.parse(await serverApi('/health')).status;
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) return 'degraded';
    return 'offline';
  }
}

const tones: Record<'ok' | 'degraded' | 'offline', BadgeTone> = {
  ok: 'success',
  degraded: 'flood',
  offline: 'danger',
};

export async function ApiStatus() {
  const status = await getStatus();
  return (
    <Badge tone={tones[status]} icon={status === 'ok' ? 'check' : 'alert'}>
      API: {status}
    </Badge>
  );
}

export function ApiStatusFallback() {
  return <Badge>API: checking…</Badge>;
}
