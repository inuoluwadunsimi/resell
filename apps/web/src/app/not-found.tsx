import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-20 text-center">
      <h1 className="text-2xl font-bold tracking-tight">We couldn&apos;t find that</h1>
      <p className="text-sm text-zinc-600">
        The event or listing may have ended, sold, or been removed.
      </p>
      <Link
        href="/"
        className="mt-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white"
      >
        Browse events
      </Link>
    </main>
  );
}
