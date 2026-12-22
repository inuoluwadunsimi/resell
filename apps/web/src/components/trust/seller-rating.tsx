import Link from 'next/link';
import { Icon } from '@/components/ui/icon';

interface Stats {
  id: string;
  displayName: string;
  rating: number | null;
  ratingCount: number;
  salesCount: number;
}

/** "Ada ★ 4.7 (12) · 30 sales", linking to the seller's profile. */
export function SellerRating({ seller, compact = false }: { seller: Stats; compact?: boolean }) {
  const sales = `${seller.salesCount} sale${seller.salesCount === 1 ? '' : 's'}`;
  return (
    <Link
      href={`/sellers/${seller.id}`}
      className="inline-flex flex-wrap items-center gap-x-1.5 hover:text-pulse-text"
    >
      {compact ? null : <span className="font-semibold">{seller.displayName}</span>}
      {seller.rating !== null ? (
        <span className="inline-flex items-center gap-1 text-ink-muted">
          <Icon name="star" size={14} filled className="text-flood-text" />
          <b className="font-semibold text-ink">{seller.rating.toFixed(1)}</b> ({seller.ratingCount}
          ) · {sales}
        </span>
      ) : (
        <span className="text-ink-muted">{seller.salesCount ? sales : 'New seller'}</span>
      )}
    </Link>
  );
}

export function Stars({ score }: { score: number }) {
  return (
    <span className="inline-flex align-[-2px]" role="img" aria-label={`${score} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon
          key={n}
          name="star"
          size={14}
          filled={n <= score}
          className={n <= score ? 'text-flood-text' : 'text-line-control'}
        />
      ))}
    </span>
  );
}
