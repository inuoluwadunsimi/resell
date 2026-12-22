import type { ReactNode } from 'react';
import { Icon, type IconName } from './icon';

const tones = {
  pulse: 'bg-pulse text-on-pulse',
  flood: 'bg-flood text-on-flood',
  success: 'bg-success-tint text-success',
  danger: 'bg-danger-tint text-danger',
  neutral: 'bg-surface-raised text-ink-muted',
} as const;

export type BadgeTone = keyof typeof tones;

/**
 * A short uppercase status tag. pulse = you, flood = time pressure,
 * success = money safe/done, danger = went wrong, neutral = everything else.
 */
export function Badge({
  tone = 'neutral',
  icon,
  children,
  className = '',
}: {
  tone?: BadgeTone;
  icon?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs leading-4 font-semibold tracking-[0.06em] whitespace-nowrap uppercase ${tones[tone]} ${className}`}
    >
      {icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </span>
  );
}
