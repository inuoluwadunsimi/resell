'use client';

import {
  computeFees,
  nairaToKobo,
  type AuctionDto,
  type BidResultDto,
  type MyBidDto,
} from '@resell/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate, formatPrice } from '@/lib/format';

const POLL_MS = 5_000;

/**
 * Live auction panel: current bid, countdown, the viewer's bid and the bid form.
 * `walletBalance` is null when signed out. The API decides every amount; these are previews.
 */
export function BidBox({
  initial,
  isSeller,
  walletBalance,
}: {
  initial: AuctionDto;
  isSeller: boolean;
  walletBalance: number | null;
}) {
  const [auction, setAuction] = useState(initial);
  const [balance, setBalance] = useState(walletBalance);
  const open = auction.status === 'open';

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      api<AuctionDto>(`/listings/${auction.listingId}/auction`)
        .then(setAuction)
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, auction.listingId]);

  const refreshWallet = () =>
    api<{ balanceKobo: number }>('/wallet')
      .then((w) => setBalance(w.balanceKobo))
      .catch(() => undefined);

  return (
    <div className="flex w-full flex-col gap-4">
      <Summary auction={auction} />
      {auction.myBid ? <MyBid auction={auction} bid={auction.myBid} onChange={setAuction} /> : null}
      {open && !isSeller ? (
        balance === null ? (
          <Link
            href={`/login?next=${encodeURIComponent(`/listings/${auction.listingId}`)}`}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-zinc-900 px-6 text-sm font-medium text-white"
          >
            Sign in to bid
          </Link>
        ) : (
          <BidForm
            // Re-prefill when someone else bids.
            key={auction.minNextBidKobo}
            auction={auction}
            walletBalance={balance}
            onBid={(next) => {
              setAuction(next);
              void refreshWallet();
            }}
          />
        )
      ) : null}
      {isSeller && open ? (
        <p className="text-sm text-zinc-600">
          This is your auction. It can&apos;t be cancelled once someone bids.
        </p>
      ) : null}
      <History auction={auction} />
    </div>
  );
}

function Summary({ auction }: { auction: AuctionDto }) {
  const open = auction.status === 'open';
  const hasBids = auction.currentBidKobo !== null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-zinc-500">
        {hasBids ? (open ? 'Current bid' : 'Winning bid') : 'Starting bid'}
      </p>
      <p className="text-3xl font-bold">
        {formatPrice(auction.currentBidKobo ?? auction.startPriceKobo)}
      </p>
      <p className="text-sm text-zinc-600">
        {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
        {auction.bidderCount > 1 ? ` from ${auction.bidderCount} bidders` : ''}
        {auction.reserveMet === null
          ? ''
          : auction.reserveMet
            ? ' · Reserve met'
            : ' · Reserve not met yet'}
      </p>
      {open ? (
        <Countdown endsAt={auction.endsAt} />
      ) : (
        <p className="text-sm font-medium text-zinc-800">
          {auction.reserveMet === false || !hasBids
            ? 'Auction ended without a sale.'
            : 'Auction ended.'}
        </p>
      )}
    </div>
  );
}

function Countdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, new Date(endsAt).getTime() - now);
  const d = Math.floor(left / 86_400_000);
  const h = Math.floor((left % 86_400_000) / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1_000);
  const text = d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
  return (
    <p className={`text-sm ${left < 5 * 60_000 ? 'font-semibold text-rose-700' : 'text-zinc-600'}`}>
      {left > 0 ? `Ends in ${text}` : 'Closing…'} · {formatEventDate(endsAt)}
    </p>
  );
}

function MyBid({
  auction,
  bid,
  onChange,
}: {
  auction: AuctionDto;
  bid: MyBidDto;
  onChange: (a: AuctionDto) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = auction.status === 'open';

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      onChange(await post<AuctionDto>(`/listings/${auction.listingId}/bids/withdraw`));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const refunds = bid.fundings.filter((f) => f.status === 'refunded');
  let headline: string | null = null;
  let tone = 'border-zinc-200 bg-zinc-50';
  if (bid.status === 'won') {
    headline = `You won with ${formatPrice(bid.amountKobo)}.`;
    tone = 'border-emerald-200 bg-emerald-50';
  } else if (bid.status === 'lost') {
    headline = "You didn't win this auction. Your money has been returned.";
  } else if (bid.status === 'withdrawn') {
    headline = 'You withdrew your bid. Your money has been returned.';
  } else if (bid.amountKobo > 0 && bid.leading) {
    headline = `You're the highest bidder at ${formatPrice(bid.amountKobo)}.`;
    tone = 'border-emerald-200 bg-emerald-50';
  } else if (bid.amountKobo > 0) {
    headline = `You've been outbid. Your ${formatPrice(bid.heldKobo)} is still held: raise your bid by paying only the difference, or take it back.`;
    tone = 'border-amber-200 bg-amber-50';
  }

  if (!headline && !bid.pendingPayment && !refunds.length) return null;
  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-3 text-sm ${tone}`}>
      {headline ? <p className="font-medium">{headline}</p> : null}
      {bid.status === 'won' && bid.orderId ? (
        <Link href={`/orders/${bid.orderId}`} className="font-medium underline underline-offset-4">
          Get your tickets
        </Link>
      ) : null}
      {bid.pendingPayment ? (
        <p>
          Waiting for your {formatPrice(bid.pendingPayment.amountKobo)} payment to bid{' '}
          {formatPrice(bid.pendingPayment.bidKobo)}.{' '}
          {bid.pendingPayment.checkoutUrl ? (
            <a
              href={bid.pendingPayment.checkoutUrl}
              className="font-medium underline underline-offset-4"
            >
              Finish paying
            </a>
          ) : null}
          <span className="block text-xs text-zinc-600">
            Your bid counts once the payment arrives. If someone outbids it first, the payment is
            refunded.
          </span>
        </p>
      ) : null}
      {refunds.length ? (
        <ul className="text-xs text-zinc-600">
          {refunds.map((f) => (
            <li key={f.id}>
              {formatPrice(f.amountKobo)} refund to your card or account:{' '}
              {f.refundStatus === 'processed'
                ? 'sent'
                : f.refundStatus === 'failed'
                  ? 'your bank refused it, so it went to your wallet'
                  : 'on its way (cards can take a few days)'}
            </li>
          ))}
        </ul>
      ) : null}
      {open && bid.status === 'active' && !bid.leading && bid.heldKobo > 0 ? (
        <Button variant="secondary" onClick={withdraw} disabled={busy} className="self-start">
          {busy ? 'Returning…' : `Take back ${formatPrice(bid.heldKobo)}`}
        </Button>
      ) : null}
      <FormError message={error} />
    </div>
  );
}

function BidForm({
  auction,
  walletBalance,
  onBid,
}: {
  auction: AuctionDto;
  walletBalance: number;
  onBid: (a: AuctionDto) => void;
}) {
  const [naira, setNaira] = useState(String(auction.minNextBidKobo / 100));
  const [busy, setBusy] = useState<'wallet' | 'paystack' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parsed = Number(naira.replace(/,/g, ''));
  const amountKobo = Number.isFinite(parsed) && parsed > 0 ? nairaToKobo(parsed) : 0;
  const valid = amountKobo >= auction.minNextBidKobo;
  const fees = computeFees(amountKobo || auction.minNextBidKobo, {
    buyerBps: auction.buyerFeeBps,
    sellerBps: 0,
  });
  const alreadyHeld = auction.myBid?.status === 'active' ? auction.myBid.heldKobo : 0;
  const payNow = Math.max(0, fees.buyerTotal - alreadyHeld);

  async function bid(method: 'wallet' | 'paystack') {
    setBusy(method);
    setError(null);
    try {
      const res = await post<BidResultDto>(`/listings/${auction.listingId}/bids`, {
        amountKobo,
        method,
      });
      if (res.checkout) return window.location.assign(res.checkout.authorizationUrl);
      onBid(res.auction);
    } catch (err) {
      setError(messageOf(err));
    }
    setBusy(null);
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void bid('paystack');
      }}
    >
      <Field
        label="Your bid (₦)"
        hint={`At least ${formatPrice(auction.minNextBidKobo)}`}
        error={naira && !valid ? `Bid at least ${formatPrice(auction.minNextBidKobo)}` : null}
      >
        {(id) => (
          <Input
            id={id}
            inputMode="numeric"
            value={naira}
            onChange={(e) => setNaira(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        )}
      </Field>
      {valid ? (
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
          <dt className="text-zinc-500">Bid</dt>
          <dd className="text-right">{formatPrice(fees.price)}</dd>
          <dt className="text-zinc-500">Buyer fee</dt>
          <dd className="text-right">{formatPrice(fees.buyerFee)}</dd>
          {alreadyHeld ? (
            <>
              <dt className="text-zinc-500">Already held</dt>
              <dd className="text-right">−{formatPrice(alreadyHeld)}</dd>
            </>
          ) : null}
          <dt className="font-medium">You pay now</dt>
          <dd className="text-right font-semibold">{formatPrice(payNow)}</dd>
        </dl>
      ) : null}
      <Button type="submit" disabled={busy !== null || !valid}>
        {busy === 'paystack' ? 'Opening Paystack…' : 'Bid with card, transfer or USSD'}
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={() => bid('wallet')}
        disabled={busy !== null || !valid || walletBalance < payNow}
        title={walletBalance < payNow ? 'Not enough in your wallet' : undefined}
      >
        {busy === 'wallet' ? 'Bidding…' : `Bid from wallet (${formatPrice(walletBalance)})`}
      </Button>
      <p className="text-xs text-zinc-500">
        Your money is held while you&apos;re in the auction. If you don&apos;t win, it goes back to
        where it came from: your wallet, card or bank account.
      </p>
      <FormError message={error} />
    </form>
  );
}

function History({ auction }: { auction: AuctionDto }) {
  if (!auction.history.length) return null;
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-semibold">Bid history</h2>
      <ul className="divide-y divide-zinc-100 text-sm">
        {auction.history.map((h, i) => (
          <li key={`${h.createdAt}-${i}`} className="flex justify-between py-1.5">
            <span className={h.mine ? 'font-medium' : 'text-zinc-600'}>
              {h.mine ? 'You' : h.bidder}
            </span>
            <span>
              {formatPrice(h.amountKobo)}
              <span className="ml-2 text-xs text-zinc-500">{formatEventDate(h.createdAt)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
