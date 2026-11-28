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
    <main className="mx-auto flex max-w-sm flex-col gap-6 px-4 py-12">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Welcome to Resell</h1>
        <p className="mt-1 text-sm text-zinc-600">What should we call you?</p>
      </div>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-lg bg-zinc-50" />}>
        <Onboarding searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
