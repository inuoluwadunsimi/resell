import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

const base =
  'inline-flex items-center justify-center gap-2 rounded-lg border font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed';

const variants = {
  primary:
    'border-transparent bg-pulse text-on-pulse hover:bg-pulse/88 disabled:bg-surface-raised disabled:text-ink-muted',
  secondary:
    'border-line-control bg-transparent text-ink hover:bg-surface-raised disabled:border-line disabled:bg-transparent disabled:text-ink-muted',
  ghost:
    'border-transparent bg-transparent text-ink hover:bg-surface-raised disabled:bg-transparent disabled:text-ink-muted',
  danger:
    'border-danger bg-transparent text-danger hover:bg-danger-tint disabled:border-line disabled:bg-transparent disabled:text-ink-muted',
} as const;

const sizes = {
  sm: 'h-9 px-3 text-sm',
  md: 'h-11 px-4 text-sm',
  lg: 'h-13 px-6 text-base',
} as const;

export type ButtonVariant = keyof typeof variants;

export function buttonClass({
  variant = 'primary',
  size = 'md',
  block = false,
  className = '',
}: {
  variant?: ButtonVariant;
  size?: keyof typeof sizes;
  block?: boolean;
  className?: string;
} = {}) {
  return `${base} ${variants[variant]} ${sizes[size]} ${block ? 'flex w-full' : ''} ${className}`;
}

function Spinner() {
  return (
    <span
      aria-hidden
      className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}

/**
 * The one button. `loading` keeps full colour and the label, and blocks clicks.
 * One `primary` per view: the money action.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  block = false,
  loading = false,
  className = '',
  type = 'button',
  children,
  ref,
  onClick,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof sizes;
  block?: boolean;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass({ variant, size, block, className })}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      {...props}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

/** A link styled as a button. */
export function ButtonLink({
  href,
  variant = 'primary',
  size = 'md',
  block = false,
  className = '',
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  size?: keyof typeof sizes;
  block?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClass({ variant, size, block, className })}>
      {children}
    </Link>
  );
}
