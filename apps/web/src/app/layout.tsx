import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

const archivoExpanded = localFont({
  src: './fonts/ArchivoExpanded-Variable.woff2',
  weight: '700 900',
  variable: '--font-archivo-expanded',
  display: 'swap',
});
const archivo = localFont({
  src: './fonts/Archivo-Variable.woff2',
  weight: '400 700',
  variable: '--font-archivo',
  display: 'swap',
});
const plexMono = localFont({
  src: [
    { path: './fonts/IBMPlexMono-Medium.woff2', weight: '500' },
    { path: './fonts/IBMPlexMono-SemiBold.woff2', weight: '600' },
  ],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'Resell · Can’t go? Pass it on.', template: '%s · Resell' },
  description:
    "Buy and sell event tickets in Nigeria from fans who can't make it. Fixed price or auction, with your money held until after the event.",
};

export const viewport: Viewport = {
  themeColor: '#0c0a11',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en-NG"
      data-theme="night"
      suppressHydrationWarning
      className={`${archivoExpanded.variable} ${archivo.variable} ${plexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-pulse focus:px-4 focus:py-2 focus:text-on-pulse"
        >
          Skip to content
        </a>
        <SiteHeader />
        <div id="main" className="flex flex-1 flex-col">
          {children}
        </div>
        <SiteFooter />
      </body>
    </html>
  );
}
