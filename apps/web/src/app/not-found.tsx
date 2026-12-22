import { ButtonLink } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-col items-start gap-4 px-4 py-20">
      <span className="type-eyebrow">404</span>
      <h1 className="type-display-md">We couldn&apos;t find that</h1>
      <p className="text-ink-muted">The event or listing may have ended, sold, or been removed.</p>
      <ButtonLink href="/" className="mt-2">
        Browse events
      </ButtonLink>
    </main>
  );
}
