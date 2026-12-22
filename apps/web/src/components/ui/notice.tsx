import type { ReactNode } from 'react';
import { Icon, type IconName } from './icon';

const tones = {
  info: { box: 'bg-surface-raised', icon: 'text-pulse-text', name: 'info' },
  success: { box: 'bg-success-tint', icon: 'text-success', name: 'check' },
  warning: { box: 'bg-surface-raised', icon: 'text-flood-text', name: 'alert' },
  danger: { box: 'bg-danger-tint', icon: 'text-danger', name: 'alert' },
} as const;

/** An inline message with an icon. `danger` is announced as an alert. */
export function Notice({
  tone = 'info',
  title,
  icon,
  children,
  className = '',
}: {
  tone?: keyof typeof tones;
  title?: ReactNode;
  icon?: IconName;
  children?: ReactNode;
  className?: string;
}) {
  const t = tones[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-lg px-4 py-3 text-sm text-ink ${t.box} ${className}`}
    >
      <Icon name={icon ?? t.name} size={18} className={`mt-px ${t.icon}`} />
      <div className="min-w-0 flex-1">
        {title ? <strong className="block font-semibold">{title}</strong> : null}
        {children}
      </div>
    </div>
  );
}
