import Link from 'next/link';
import { Icon } from '@/components/ui/icon';
import { Logo } from '@/components/ui/logo';
import { COMPANY } from '@/lib/legal';
import { ThemeToggle } from './theme-toggle';

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 text-sm text-ink-muted">
        <p className="flex items-center gap-2 text-ink">
          <Icon name="shield-check" size={18} className="text-success" />
          Your money is held until after the event. Sellers are paid only if there&apos;s no
          problem.
        </p>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/buyer-protection" className="hover:text-ink">
              Buyer protection
            </Link>
            <Link href="/terms" className="hover:text-ink">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-ink">
              Privacy
            </Link>
            <a href={`mailto:${COMPANY.supportEmail}`} className="hover:text-ink">
              Contact
            </a>
          </nav>
          <ThemeToggle />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Logo size={16} label="Resell" className="text-ink-muted" />
          <p>Payments by Paystack. Resell is not affiliated with event organisers.</p>
        </div>
      </div>
    </footer>
  );
}
