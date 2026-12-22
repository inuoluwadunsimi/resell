import type { ReactNode } from 'react';
import { formatPrice } from '@/lib/format';

const sizes = {
  xl: 'text-[40px] leading-none tracking-[-0.02em]',
  md: 'text-xl leading-6',
  sm: 'text-sm leading-5',
} as const;

/** A naira amount in the mono face, from integer kobo. */
export function Price({
  kobo,
  size = 'md',
  label,
  fee,
  className = '',
}: {
  kobo: number | null | undefined;
  size?: keyof typeof sizes;
  label?: ReactNode;
  fee?: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex flex-col gap-0.5 ${className}`}>
      {label ? <span className="type-eyebrow">{label}</span> : null}
      <span className={`type-num text-ink ${sizes[size]}`}>{formatPrice(kobo)}</span>
      {fee ? <span className="text-[13px] leading-[18px] text-ink-muted">{fee}</span> : null}
    </span>
  );
}
