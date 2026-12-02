import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/legal/legal-page';
import { COMPANY, POLICY } from '@/lib/legal';

export const metadata: Metadata = { title: 'Terms of use' };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use">
      <p>
        These terms are an agreement between you and {COMPANY.legalName} ({COMPANY.rcNumber}),{' '}
        {COMPANY.address} (&quot;Resell&quot;, &quot;we&quot;). By using Resell you accept them. If
        you don&apos;t, please don&apos;t use the service.
      </p>

      <h2>1. What Resell is</h2>
      <p>
        Resell is a marketplace where people sell event tickets they can&apos;t use to other people,
        at a fixed price or by timed auction. We are not the event organiser and we don&apos;t own
        the tickets. The sale is between the buyer and the seller; we run the platform, hold the
        payment in escrow and handle disputes.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>You must be at least 18 and able to enter a binding contract in Nigeria.</li>
        <li>
          You sign in with a one-time code sent to your email or phone. Keep access to them secure;
          you are responsible for activity on your account.
        </li>
        <li>
          One person, one account. Using several accounts to bid on, buy or review your own listings
          is not allowed.
        </li>
      </ul>

      <h2>3. Selling</h2>
      <ul>
        <li>
          You may only list tickets you own and have the right to resell, that are genuine, valid
          for the event listed and not sold or listed anywhere else. Uploading the same ticket twice
          is blocked.
        </li>
        <li>
          Describe the tickets accurately (type, seats, number). Some organisers forbid resale or
          name tickets to a person; it is your responsibility to check the organiser&apos;s rules.
        </li>
        <li>
          When a buyer pays, the ticket files you uploaded are released to them. You must not use,
          transfer or cancel the tickets afterwards.
        </li>
        <li>
          Our seller fee is {POLICY.sellerFeePercent}% of the sale price, deducted from your payout.
          You are paid to your verified bank account {POLICY.releaseHours} hours after the event
          starts, unless the buyer has reported a problem.
        </li>
        <li>
          If a dispute is decided against you, the buyer is refunded and you are not paid for that
          sale. Repeated problems lead to suspension.
        </li>
      </ul>

      <h2>4. Buying and bidding</h2>
      <ul>
        <li>
          Buyers pay the price plus a {POLICY.buyerFeePercent}% buyer fee. Payments are processed by
          Paystack; we don&apos;t see or store your card details.
        </li>
        <li>
          A bid is a commitment to buy at that price if you win. The bid plus the buyer fee is held
          while the auction runs. Auctions may be extended by a few minutes when bids arrive near
          the end.
        </li>
        <li>
          Sales are final once tickets are released, except as described in our{' '}
          <Link href="/buyer-protection">buyer protection policy</Link>.
        </li>
      </ul>

      <h2>5. Your wallet</h2>
      <ul>
        <li>
          Your Resell wallet holds money from sales, refunds and top-ups. It is not a bank account
          and earns no interest.
        </li>
        <li>
          Topped-up money can be spent at once but withdrawn only after {POLICY.topupHoldDays} days,
          to protect against card fraud. Withdrawals go to a bank account in your name.
        </li>
      </ul>

      <h2>6. Things you must not do</h2>
      <ul>
        <li>List fake, duplicate, stolen or already-used tickets.</li>
        <li>Ask buyers to pay outside Resell, or bid on your own listings.</li>
        <li>Use stolen cards or accounts, or try to interfere with the service.</li>
        <li>Harass other users in dispute messages or reviews.</li>
      </ul>
      <p>
        We may remove listings, hold payouts and suspend accounts that break these terms. When we
        suspend an account, money owed to buyers is refunded first.
      </p>

      <h2>7. Ratings</h2>
      <p>
        Buyers can rate sellers after the event. Ratings must be honest and about the purchase. We
        may remove ratings that break these terms.
      </p>

      <h2>8. Liability</h2>
      <p>
        We provide the platform as it is. We are not responsible for the event itself (for example,
        changes, cancellations or entry decisions made by the organiser), but we will apply our
        buyer protection to purchases made on Resell. Nothing in these terms limits rights you have
        under Nigerian consumer protection law, including the Federal Competition and Consumer
        Protection Act 2018.
      </p>

      <h2>9. Changes and law</h2>
      <p>
        We may update these terms; we&apos;ll tell you about important changes before they apply.
        These terms are governed by the laws of the Federal Republic of Nigeria.
      </p>

      <p>
        Contact: <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>.
      </p>
    </LegalPage>
  );
}
