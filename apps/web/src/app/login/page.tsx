import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-10 sm:py-16">
      <div>
        <h1 className="type-display-md">Sign in or create an account</h1>
        <p className="mt-1 text-sm text-ink-muted">
          We&apos;ll send you a one-time code. No password needed.
        </p>
      </div>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-lg bg-surface-raised" />}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
