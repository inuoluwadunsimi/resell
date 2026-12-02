import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };

const links = [
  ['/admin', 'Overview'],
  ['/admin/disputes', 'Disputes'],
  ['/admin/users', 'Users'],
  ['/admin/money', 'Money'],
] as const;

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <nav className="flex flex-wrap gap-4 border-b border-zinc-200 pb-3 text-sm font-medium">
        {links.map(([href, label]) => (
          <Link key={href} href={href} className="text-zinc-700 hover:text-zinc-950">
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </main>
  );
}
