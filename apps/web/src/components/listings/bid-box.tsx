'use client';

import {
  computeFees,
  nairaToKobo,
  type AuctionDto,
  type BidResultDto,
  type MyBidDto,
} from '@resell/shared';
import { useEffect, useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/button';
import { Countdown } from '@/components/ui/countdown';
import { Icon } from '@/components/ui/icon';
import { Price } from '@/components/ui/price';
import { Field, FormError, Input } from '@/components/ui/field';
import { api, post } from '@/lib/api/client';
import { messageOf } from '@/lib/api/errors';
import { formatEventDate, formatPrice, formatWhen } from '@/lib/format';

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
          <ButtonLink
            href={`/login?next=${encodeURIComponent(`/listings/${auction.listingId}`)}`}
            size="lg"
            block
          >
            Sign in to bid
          </ButtonLink>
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
        <p className="text-sm text-ink-muted">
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
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <Price
          size="xl"
          label={hasBids ? (open ? 'Top bid' : 'Winning bid') : 'Starting bid'}
          kobo={auction.currentBidKobo ?? auction.startPriceKobo}
        />
        {open ? <Countdown endsAt={auction.endsAt} endedLabel="Closing…" /> : null}
      </div>
      <p className="text-sm text-ink-muted">
        {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
        {auction.bidderCount > 1 ? ` from ${auction.bidderCount} bidders` : ''}
        {auction.reserveMet === null
          ? ''
          : auction.reserveMet
            ? ' · Reserve met'
            : ' · Reserve not met yet'}
      </p>
      {open ? (
        <p className="text-[13px] leading-[18px] text-ink-muted">
          Ends {formatWhen(auction.endsAt)}
        </p>
      ) : (
        <p className="text-sm font-semibold">
          {auction.reserveMet === false || !hasBids
            ? 'Auction ended without a sale.'
            : 'Auction ended.'}
        </p>
      )}
    </div>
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
  let tone = 'bg-surface-raised';
  if (bid.status === 'won') {
    headline = `You won with ${formatPrice(bid.amountKobo)}.`;
    tone = 'bg-success-tint';
  } else if (bid.status === 'lost') {
    headline = "You didn't win this auction. Your money has been returned.";
  } else if (bid.status === 'withdrawn') {
    headline = 'You withdrew your bid. Your money has been returned.';
  } else if (bid.amountKobo > 0 && bid.leading) {
    headline = `You're the highest bidder at ${formatPrice(bid.amountKobo)}.`;
    tone = 'bg-pulse-tint';
  } else if (bid.amountKobo > 0) {
    headline = `You've been outbid. Your ${formatPrice(bid.heldKobo)} is still held: raise your bid by paying only the difference, or take it back.`;
    tone = 'bg-surface-raised ring-1 ring-flood-text';
  }

  if (!headline && !bid.pendingPayment && !refunds.length) return null;
  return (
    <div className={`flex flex-col gap-2 rounded-lg p-3 text-sm ${tone}`}>
      {headline ? <p className="font-semibold">{headline}</p> : null}
      {bid.status === 'won' && bid.orderId ? (
        <ButtonLink href={`/orders/${bid.orderId}`} block>
          Get your tickets
        </ButtonLink>
      ) : null}
      {bid.pendingPayment ? (
        <p>
          Waiting for your {formatPrice(bid.pendingPayment.amountKobo)} payment to bid{' '}
          {formatPrice(bid.pendingPayment.bidKobo)}.{' '}
          {bid.pendingPayment.checkoutUrl ? (
            <a href={bid.pendingPayment.checkoutUrl} className="link font-semibold">
              Finish paying
            </a>
          ) : null}
          <span className="mt-1 block text-[13px] leading-[18px] text-ink-muted">
            Your bid counts once the payment arrives. If someone outbids it first, the payment is
            refunded.
          </span>
        </p>
      ) : null}
      {refunds.length ? (
        <ul className="text-[13px] leading-[18px] text-ink-muted">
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
        <Button variant="secondary" onClick={withdraw} loading={busy} className="self-start">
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
        <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 border-t-2 border-dashed border-line pt-3 text-sm">
          <dt className="text-ink-muted">Bid</dt>
          <dd className="type-num text-right">{formatPrice(fees.price)}</dd>
          <dt className="text-ink-muted">Buyer fee</dt>
          <dd className="type-num text-right">{formatPrice(fees.buyerFee)}</dd>
          {alreadyHeld ? (
            <>
              <dt className="text-ink-muted">Already held</dt>
              <dd className="type-num text-right">−{formatPrice(alreadyHeld)}</dd>
            </>
          ) : null}
          <dt className="font-semibold">You pay now</dt>
          <dd className="type-num text-right text-base">{formatPrice(payNow)}</dd>
        </dl>
      ) : null}
      <Button
        type="submit"
        size="lg"
        block
        loading={busy === 'paystack'}
        disabled={busy === 'wallet' || !valid}
      >
        {busy === 'paystack' ? 'Opening Paystack…' : 'Bid with card, transfer or USSD'}
      </Button>
      <Button
        type="button"
        variant="secondary"
        block
        onClick={() => bid('wallet')}
        loading={busy === 'wallet'}
        disabled={busy === 'paystack' || !valid || walletBalance < payNow}
        title={walletBalance < payNow ? 'Not enough in your wallet' : undefined}
      >
        {busy === 'wallet' ? 'Bidding…' : `Bid from wallet (${formatPrice(walletBalance)})`}
      </Button>
      <p className="flex items-start gap-1.5 text-[13px] leading-[18px] text-ink-muted">
        <Icon name="shield-check" size={16} className="mt-px text-success" />
        <span>
          Your money is held while you&apos;re in the auction. If you don&apos;t win, it goes back
          to where it came from: your wallet, card or bank account.
        </span>
      </p>
      <FormError message={error} />
    </form>
  );
}

function History({ auction }: { auction: AuctionDto }) {
  if (!auction.history.length) return null;
  return (
    <section className="flex flex-col gap-1">
      <h2 className="type-eyebrow">Bid history</h2>
      <ul className="divide-y divide-line text-sm">
        {auction.history.map((h, i) => (
          <li key={`${h.createdAt}-${i}`} className="flex justify-between py-1.5">
            <span className={h.mine ? 'font-semibold text-pulse-text' : 'text-ink-muted'}>
              {h.mine ? 'You' : h.bidder}
            </span>
            <span>
              <span className="type-num">{formatPrice(h.amountKobo)}</span>
              <span className="ml-2 text-xs text-ink-muted">{formatEventDate(h.createdAt)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
