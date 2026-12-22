import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from './icon';
import { Notice } from './notice';

export const controlClass =
  'w-full rounded-lg border border-line-control bg-surface-raised px-3 text-base text-ink placeholder:text-ink-muted placeholder:opacity-100 aria-[invalid=true]:border-danger disabled:opacity-55';

type Aria = { 'aria-describedby'?: string; 'aria-invalid'?: true };

/**
 * Label, control, then a hint or an error. `children` gets the control id and
 * aria props to spread onto the control.
 */
export function Field({
  label,
  hint,
  error,
  children,
  className = '',
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: (id: string, aria: Aria) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  const aria: Aria = {
    'aria-describedby': error || hint ? msgId : undefined,
    'aria-invalid': error ? true : undefined,
  };
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-semibold text-ink">
        {label}
      </label>
      {children(id, aria)}
      {error ? (
        <p
          id={msgId}
          role="alert"
          className="flex items-start gap-1 text-[13px] leading-[18px] text-danger"
        >
          <Icon name="alert" size={16} className="mt-px" />
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-[13px] leading-[18px] text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Input({
  className = '',
  ref,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} {...props} className={`${controlClass} h-11 ${className}`} />;
}

export function Select({
  className = '',
  ref,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return <select ref={ref} {...props} className={`${controlClass} h-11 ${className}`} />;
}

export function Textarea({
  className = '',
  ref,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea ref={ref} {...props} className={`${controlClass} min-h-24 py-2.5 ${className}`} />
  );
}

/** A form-level error. */
export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <Notice tone="danger">{message}</Notice>;
}
