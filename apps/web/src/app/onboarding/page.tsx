import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProfileForm } from '@/components/profile-form';
import { requireUser } from '@/lib/api/server';
import { safeNext } from '@/lib/safe-next';

export const metadata: Metadata = { title: 'Welcome' };

async function Onboarding({
  searchParams,
}: {
  searchParams: PageProps<'/onboarding'>['searchParams'];
}) {
  const next = safeNext((await searchParams).next as string | undefined);
  const user = await requireUser(`/onboarding?next=${encodeURIComponent(next)}`);
  return (
    <ProfileForm initialName={user.displayName ?? ''} submitLabel="Continue" redirectTo={next} />
  );
}

export default function OnboardingPage({ searchParams }: PageProps<'/onboarding'>) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-10 sm:py-16">
      <div>
        <h1 className="type-display-md">Welcome to Resell</h1>
        <p className="mt-1 text-sm text-ink-muted">What should we call you?</p>
      </div>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-lg bg-surface-raised" />}>
        <Onboarding searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
