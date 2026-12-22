import type { ReactNode } from 'react';
import { POLICY_DATE } from '@/lib/legal';

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <header>
        <h1 className="type-display-md">{title}</h1>
        <p className="mt-2 text-sm text-ink-muted">Last updated {POLICY_DATE}</p>
      </header>
      <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-ink [&_a]:text-pulse-text [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-6 [&_h2]:font-display [&_h2]:text-xl [&_h2]:leading-tight [&_h2]:font-extrabold [&_h2]:uppercase [&_h2]:text-ink [&_strong]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1">
        {children}
      </div>
    </main>
  );
}
