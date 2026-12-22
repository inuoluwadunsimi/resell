'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './button';
import { Notice } from './notice';

/**
 * A modal confirmation on the native <dialog>, replacing window.confirm.
 * Escape, the backdrop and Cancel all call `onCancel`. Focus starts on Confirm,
 * or on Cancel for `danger`.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'pulse',
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'pulse' | 'danger';
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const cancel = () => {
    if (!busy) onCancel();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={children ? bodyId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) cancel();
      }}
      className="m-auto w-[min(100%-32px,420px)] rounded-xl border border-line bg-surface p-6 text-ink shadow-pop backdrop:bg-scrim"
    >
      {open ? (
        <>
          <h2 id={titleId} className="mb-2 text-[19px] leading-[26px] font-semibold">
            {title}
          </h2>
          {children ? (
            <div id={bodyId} className="text-ink-muted">
              {children}
            </div>
          ) : null}
          {error ? (
            <Notice tone="danger" className="mt-4">
              {error}
            </Notice>
          ) : null}
          <div className="mt-6 flex flex-wrap-reverse justify-end gap-2">
            <Button variant="ghost" onClick={cancel} disabled={busy} autoFocus={tone === 'danger'}>
              {cancelLabel}
            </Button>
            <Button
              variant={tone === 'danger' ? 'danger' : 'primary'}
              onClick={onConfirm}
              loading={busy}
              autoFocus={tone !== 'danger'}
            >
              {confirmLabel}
            </Button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

type Ask = {
  title: ReactNode;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'pulse' | 'danger';
  /** Runs while the dialog shows a spinner; a thrown error is shown inside it. */
  action: () => Promise<void>;
};

/**
 * `const [confirm, dialog] = useConfirm(); … confirm({title, action}); … return <>{dialog}…</>`.
 * The dialog stays open with a spinner until `action` settles and shows its error if it fails.
 */
export function useConfirm(errorMessage: (err: unknown) => string) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = useCallback((next: Ask) => {
    setError(null);
    setAsk(next);
  }, []);

  const dialog = (
    <ConfirmDialog
      open={ask !== null}
      title={ask?.title}
      confirmLabel={ask?.confirmLabel}
      cancelLabel={ask?.cancelLabel}
      tone={ask?.tone}
      busy={busy}
      error={error}
      onCancel={() => setAsk(null)}
      onConfirm={async () => {
        if (!ask) return;
        setBusy(true);
        setError(null);
        try {
          await ask.action();
          setAsk(null);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {ask?.body}
    </ConfirmDialog>
  );
  return [confirm, dialog] as const;
}
