import type { SellerProfileDto } from '@resell/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Stars } from '@/components/trust/seller-rating';
import { ApiError } from '@/lib/api/errors';
import { serverApi } from '@/lib/api/server';
import { formatShortDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Seller' };

async function Profile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let seller: SellerProfileDto;
  try {
    seller = await serverApi<SellerProfileDto>(`/sellers/${id}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  const { stats } = seller;
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{seller.displayName}</h1>
        <p className="text-sm text-zinc-600">
          On Resell since {new Date(seller.memberSince).getFullYear()} · {stats.salesCount}{' '}
          completed sale{stats.salesCount === 1 ? '' : 's'}
        </p>
        {stats.rating !== null ? (
          <p className="text-lg">
            <Stars score={Math.round(stats.rating)} />{' '}
            <span className="font-semibold">{stats.rating.toFixed(1)}</span>{' '}
            <span className="text-sm text-zinc-600">
              from {stats.ratingCount} rating{stats.ratingCount === 1 ? '' : 's'}
            </span>
          </p>
        ) : (
          <p className="text-sm text-zinc-500">No ratings yet.</p>
        )}
      </header>

      {seller.reviews.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">What buyers say</h2>
          <ul className="flex flex-col gap-2">
            {seller.reviews.map((r, i) => (
              <li key={i} className="rounded-xl border border-zinc-200 p-4 text-sm">
                <p>
                  <Stars score={r.score} />{' '}
                  <span className="text-zinc-500">
                    {r.eventName} · {formatShortDate(r.createdAt)}
                  </span>
                </p>
                {r.comment ? <p className="mt-1 text-zinc-800">{r.comment}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export default function SellerPage({ params }: PageProps<'/sellers/[id]'>) {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-10">
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-50" />}>
        <Profile params={params} />
      </Suspense>
    </main>
  );
}
