const styles: Record<string, string> = {
  draft: 'bg-zinc-100 text-zinc-700',
  active: 'bg-emerald-100 text-emerald-800',
  reserved: 'bg-violet-100 text-violet-800',
  sold: 'bg-sky-100 text-sky-800',
  expired: 'bg-amber-100 text-amber-800',
  cancelled: 'bg-rose-100 text-rose-800',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${styles[status] ?? styles.draft}`}
    >
      {status}
    </span>
  );
}
