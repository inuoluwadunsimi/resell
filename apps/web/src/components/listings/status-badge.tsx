import { Badge, type BadgeTone } from '@/components/ui/badge';

const tones: Record<string, BadgeTone> = {
  draft: 'neutral',
  active: 'pulse',
  reserved: 'flood',
  sold: 'success',
  expired: 'neutral',
  cancelled: 'neutral',
};

const labels: Record<string, string> = { active: 'Live' };

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={tones[status] ?? 'neutral'}>{labels[status] ?? status}</Badge>;
}
