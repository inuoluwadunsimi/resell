import Link from 'next/link';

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
    <Link href={`/sellers/${seller.id}`} className="hover:underline">
      {compact ? null : <span>{seller.displayName} </span>}
      {seller.rating !== null ? (
        <span className="text-zinc-600">
          <span className="text-amber-500" aria-hidden>
            ★
          </span>{' '}
          {seller.rating.toFixed(1)} ({seller.ratingCount}) · {sales}
        </span>
      ) : (
        <span className="text-zinc-500">{seller.salesCount ? sales : 'New seller'}</span>
      )}
    </Link>
  );
}

export function Stars({ score }: { score: number }) {
  return (
    <span className="text-amber-500" aria-label={`${score} out of 5 stars`}>
      {'★'.repeat(score)}
      <span className="text-zinc-300">{'★'.repeat(5 - score)}</span>
    </span>
  );
}
