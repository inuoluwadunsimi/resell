import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/legal/legal-page';
import { COMPANY, POLICY } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Buyer protection',
  description: 'How escrow, disputes and refunds work on Resell.',
};

export default function BuyerProtectionPage() {
  return (
    <LegalPage title="Buyer protection and refunds">
      <p>
        Every purchase on Resell is covered. Your money is held in escrow and the seller is only
        paid after the event, once nobody has reported a problem.
      </p>

      <h2>How escrow works</h2>
      <ul>
        <li>
          When you pay, the money is held by Resell (in our Paystack account), not the seller.
        </li>
        <li>Your tickets are released to you as soon as the payment is confirmed.</li>
        <li>
          The seller is paid {POLICY.releaseHours} hours after the event starts, unless you have
          reported a problem.
        </li>
      </ul>

      <h2>Reporting a problem</h2>
      <p>
        From your order page, choose <strong>Report a problem</strong> any time after paying and
        until the seller is paid. You can report if:
      </p>
      <ul>
        <li>you were refused entry with the ticket;</li>
        <li>the ticket file doesn&apos;t work or can&apos;t be scanned;</li>
        <li>the ticket doesn&apos;t match the listing (type, seats, date);</li>
        <li>the event was cancelled or postponed;</li>
        <li>anything else went wrong with the tickets.</li>
      </ul>
      <p>
        Reporting puts the seller&apos;s payout on hold. Both of you can reply and add evidence
        (photos or PDFs, such as a picture of the gate or an email from the organiser). Our team
        reviews it and decides, usually within 3 working days.
      </p>

      <h2>What you get back</h2>
      <ul>
        <li>
          If we decide in your favour, you get the <strong>full amount</strong> back: the ticket
          price and the {POLICY.buyerFeePercent}% buyer fee.
        </li>
        <li>
          Money goes back to where it came from: card and bank payments are refunded through
          Paystack (cards can take 5 to 10 working days to show), and wallet payments go back to
          your Resell wallet straight away.
        </li>
        <li>
          If your bank can&apos;t accept the refund, we put it in your Resell wallet instead, and
          you can withdraw it to your bank account.
        </li>
      </ul>

      <h2>Auctions</h2>
      <ul>
        <li>
          When you bid, the bid plus the buyer fee is held. If you&apos;re outbid it stays held so
          raising only costs the difference; you can withdraw an outbid bid at any time.
        </li>
        <li>
          When the auction ends, the winning bid pays for the tickets and every other bidder gets
          their money back to where it came from. Winning purchases have the same protection as any
          other.
        </li>
      </ul>

      <h2>What isn&apos;t covered</h2>
      <ul>
        <li>Changing your mind after paying: tickets are released at once, so sales are final.</li>
        <li>Problems reported after the seller has been paid.</li>
        <li>
          Tickets sold or delivered outside Resell. Never pay a seller directly: we can only protect
          payments made on Resell.
        </li>
      </ul>

      <p>
        Questions? Email <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>. See
        also our <Link href="/terms">terms</Link>.
      </p>
    </LegalPage>
  );
}
