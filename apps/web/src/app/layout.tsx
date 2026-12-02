import type { Metadata } from 'next';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Resell', template: '%s · Resell' },
  description:
    "Resell event tickets you can't use — fixed price or auction, paid safely via escrow.",
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en-NG">
      <body className="min-h-dvh bg-white text-zinc-900 antialiased">
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
