import Link from 'next/link';
import { COMPANY } from '@/lib/legal';

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-zinc-200">
      <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-8 text-sm text-zinc-600 sm:flex-row sm:items-center sm:justify-between">
        <nav className="flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/buyer-protection" className="hover:text-zinc-900">
            Buyer protection
          </Link>
          <Link href="/terms" className="hover:text-zinc-900">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-zinc-900">
            Privacy
          </Link>
          <a href={`mailto:${COMPANY.supportEmail}`} className="hover:text-zinc-900">
            Contact
          </a>
        </nav>
        <p>Payments by Paystack. Resell is not affiliated with event organisers.</p>
      </div>
    </footer>
  );
}
