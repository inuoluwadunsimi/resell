import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal/legal-page';
import { COMPANY } from '@/lib/legal';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        {COMPANY.legalName} (&quot;Resell&quot;) is the data controller for personal data processed
        on Resell. We follow the Nigeria Data Protection Act 2023. This policy explains what we
        collect, why, and your rights.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account:</strong> your email address and/or phone number, and the display name you
          choose.
        </li>
        <li>
          <strong>Payouts:</strong> your bank, account number and the account name your bank
          confirms (through Paystack).
        </li>
        <li>
          <strong>Transactions:</strong> listings, bids, orders, wallet entries, payments, refunds
          and payouts. Card details are handled by Paystack; we never see or store them.
        </li>
        <li>
          <strong>Tickets and disputes:</strong> ticket files sellers upload (including barcodes,
          which we fingerprint to stop the same ticket being sold twice), dispute messages and
          evidence, and ratings.
        </li>
        <li>
          <strong>Technical:</strong> your IP address and browser details, used for security and
          rate limiting, and a session cookie that keeps you signed in. We don&apos;t use
          advertising or tracking cookies.
        </li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the marketplace: sign-in, sales, escrow, payouts and refunds (contract).</li>
        <li>
          To prevent fraud, duplicate tickets and abuse, and to resolve disputes (legitimate
          interests).
        </li>
        <li>To keep financial records as the law requires (legal obligation).</li>
        <li>
          To send you messages about your account and transactions by email and SMS. We don&apos;t
          send marketing without your consent.
        </li>
      </ul>

      <h2>Who we share it with</h2>
      <ul>
        <li>
          <strong>The other party to a sale:</strong> buyers see the seller&apos;s display name and
          rating; in a dispute, both sides see each other&apos;s messages. Bidders are shown to
          others only as &quot;Bidder 1&quot;, &quot;Bidder 2&quot;.
        </li>
        <li>
          <strong>Service providers</strong> who process data for us: Paystack (payments, bank
          verification, transfers, refunds), Resend (email), Termii (SMS) and our hosting provider.
        </li>
        <li>Authorities, when the law requires it or to prevent fraud.</li>
      </ul>
      <p>
        Some providers process data outside Nigeria; where they do, we rely on safeguards permitted
        by the Nigeria Data Protection Act.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Account data for as long as your account is open. Transaction and ledger records for at
        least six years after the transaction, as financial records. Ticket files and dispute
        evidence for as long as needed to settle the sale and any dispute.
      </p>

      <h2>Your rights</h2>
      <p>
        You can ask to access, correct or delete your data, object to or restrict how we use it, or
        receive a copy. Email <a href={`mailto:${COMPANY.privacyEmail}`}>{COMPANY.privacyEmail}</a>.
        Some records (such as completed transactions) must be kept even if you close your account.
        You can also complain to the Nigeria Data Protection Commission.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit, sign-in codes are stored hashed, ticket files are private and
        only released to the buyer who paid, and access to our systems is restricted.
      </p>

      <h2>Changes</h2>
      <p>We&apos;ll post any changes here and tell you about important ones.</p>
    </LegalPage>
  );
}
