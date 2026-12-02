import { formatNaira } from '@resell/shared';

/** A notification before it is addressed: rendered to email (always) and SMS (when `sms` is set). */
export interface Message {
  kind: string;
  /** Identifies this message; with the user and channel it makes queueing idempotent. */
  key: string;
  subject: string;
  paragraphs: string[];
  /** A button to the relevant page, as a path on the web app. */
  action?: { label: string; path: string };
  /** Short text for SMS. Only time-sensitive or money messages get one. */
  sms?: string;
}

const naira = (kobo: number) => formatNaira(kobo);

export const messages = {
  orderPaidBuyer: (o: { orderId: string; eventName: string; totalKobo: number }): Message => ({
    kind: 'order_paid_buyer',
    key: `order-paid-buyer:${o.orderId}`,
    subject: `Your tickets for ${o.eventName}`,
    paragraphs: [
      `You paid ${naira(o.totalKobo)} and your tickets are ready to download.`,
      "Your money is held until after the event. If the tickets don't work, report a problem from your order page before the seller is paid.",
    ],
    action: { label: 'Get your tickets', path: `/orders/${o.orderId}` },
  }),

  orderPaidSeller: (o: { orderId: string; eventName: string; payoutKobo: number }): Message => ({
    kind: 'order_paid_seller',
    key: `order-paid-seller:${o.orderId}`,
    subject: `You sold your tickets for ${o.eventName}`,
    paragraphs: [
      `A buyer has paid. You'll receive ${naira(o.payoutKobo)} after the event, to your default bank account, unless the buyer reports a problem.`,
    ],
    action: { label: 'View the sale', path: `/orders/${o.orderId}` },
    sms: `Resell: you sold your tickets for ${o.eventName}. ${naira(o.payoutKobo)} will be paid to you after the event.`,
  }),

  saleReleased: (o: {
    orderId: string;
    eventName: string;
    payoutKobo: number;
    toBank: boolean;
  }): Message => ({
    kind: 'sale_released',
    key: `sale-released:${o.orderId}`,
    subject: `${naira(o.payoutKobo)} for ${o.eventName} is on its way`,
    paragraphs: [
      o.toBank
        ? `We've sent ${naira(o.payoutKobo)} to your bank account for your sale of tickets for ${o.eventName}.`
        : `${naira(o.payoutKobo)} for your sale of tickets for ${o.eventName} is in your Resell wallet. Add a bank account to withdraw it.`,
    ],
    action: o.toBank ? undefined : { label: 'Open your wallet', path: '/wallet' },
  }),

  payoutReturned: (p: { reference: string; amountKobo: number }): Message => ({
    kind: 'payout_returned',
    key: `payout-returned:${p.reference}`,
    subject: `Your transfer of ${naira(p.amountKobo)} didn't go through`,
    paragraphs: [
      `The bank transfer of ${naira(p.amountKobo)} failed, so the money is back in your Resell wallet. Check your bank details and withdraw again.`,
    ],
    action: { label: 'Open your wallet', path: '/wallet' },
    sms: `Resell: your transfer of ${naira(p.amountKobo)} failed and is back in your wallet. Check your bank details.`,
  }),

  outbid: (b: {
    listingId: string;
    eventName: string;
    newBidKobo: number;
    stepKey: string;
  }): Message => ({
    kind: 'outbid',
    key: `outbid:${b.stepKey}`,
    subject: `You've been outbid on ${b.eventName}`,
    paragraphs: [
      `Someone bid ${naira(b.newBidKobo)}. Your money is still held, so raising only costs the difference. You can also withdraw your bid and get your money back.`,
    ],
    action: { label: 'Raise your bid', path: `/listings/${b.listingId}` },
  }),

  auctionWon: (a: { orderId: string; eventName: string; totalKobo: number }): Message => ({
    kind: 'auction_won',
    key: `auction-won:${a.orderId}`,
    subject: `You won the auction for ${a.eventName}`,
    paragraphs: [
      `Your winning bid has been paid from the money you held (${naira(a.totalKobo)} including the buyer fee). Your tickets are ready to download.`,
    ],
    action: { label: 'Get your tickets', path: `/orders/${a.orderId}` },
    sms: `Resell: you won the auction for ${a.eventName}! Your tickets are ready in your account.`,
  }),

  auctionLost: (a: { listingId: string; eventName: string }): Message => ({
    kind: 'auction_lost',
    key: `auction-lost:${a.listingId}`,
    subject: `The auction for ${a.eventName} has ended`,
    paragraphs: [
      "You didn't win this time. The money you held is on its way back: wallet money is back in your wallet now, and card or bank payments are refunded to where they came from (cards can take a few days).",
    ],
    action: { label: 'Find more tickets', path: '/' },
  }),

  auctionEndedSeller: (a: {
    listingId: string;
    eventName: string;
    soldForKobo: number | null;
    orderId: string | null;
  }): Message => ({
    kind: 'auction_ended_seller',
    key: `auction-ended-seller:${a.listingId}`,
    subject:
      a.soldForKobo !== null
        ? `Your auction for ${a.eventName} sold for ${naira(a.soldForKobo)}`
        : `Your auction for ${a.eventName} ended without a sale`,
    paragraphs: [
      a.soldForKobo !== null
        ? "The winner has paid. You'll be paid after the event unless the buyer reports a problem."
        : 'No bid met your reserve price, so nothing was sold. You can list the tickets again.',
    ],
    action:
      a.orderId !== null
        ? { label: 'View the sale', path: `/orders/${a.orderId}` }
        : { label: 'Your listings', path: '/account/listings' },
    sms:
      a.soldForKobo !== null
        ? `Resell: your auction for ${a.eventName} sold for ${naira(a.soldForKobo)}.`
        : undefined,
  }),

  disputeOpenedSeller: (d: { orderId: string; eventName: string }): Message => ({
    kind: 'dispute_opened_seller',
    key: `dispute-opened-seller:${d.orderId}`,
    subject: `A buyer reported a problem with your tickets for ${d.eventName}`,
    paragraphs: [
      'Your payout for this sale is on hold while we look into it. Reply on the order page with anything that helps, such as proof the tickets were valid.',
    ],
    action: { label: 'Reply now', path: `/orders/${d.orderId}` },
    sms: `Resell: a buyer reported a problem with your tickets for ${d.eventName}. Your payout is on hold. Please reply in your account.`,
  }),

  disputeOpenedAdmin: (d: { disputeId: string; eventName: string; reason: string }): Message => ({
    kind: 'dispute_opened_admin',
    key: `dispute-opened-admin:${d.disputeId}`,
    subject: `New dispute: ${d.eventName}`,
    paragraphs: [`Reason: ${d.reason}.`],
    action: { label: 'Review it', path: `/admin/disputes/${d.disputeId}` },
  }),

  disputeMessage: (d: {
    orderId: string;
    eventName: string;
    from: string;
    messageId: string;
  }): Message => ({
    kind: 'dispute_message',
    key: `dispute-message:${d.messageId}`,
    subject: `New message about your ${d.eventName} order`,
    paragraphs: [`${d.from} replied about the problem reported with this order.`],
    action: { label: 'Read it', path: `/orders/${d.orderId}` },
  }),

  disputeResolved: (d: {
    orderId: string;
    eventName: string;
    party: 'buyer' | 'seller';
    refunded: boolean;
    note: string;
  }): Message => ({
    kind: 'dispute_resolved',
    key: `dispute-resolved:${d.orderId}:${d.party}`,
    subject: `We've decided the problem with ${d.eventName}`,
    paragraphs: [
      d.refunded
        ? d.party === 'buyer'
          ? 'We decided in your favour. The full amount is being refunded to where you paid from (cards can take a few days; wallet money is back now).'
          : 'We decided for the buyer and refunded them, so you will not be paid for this sale.'
        : d.party === 'buyer'
          ? 'We decided the sale stands, so the seller will be paid.'
          : "We decided the sale stands. You'll be paid as normal.",
      `Our note: ${d.note}`,
    ],
    action: { label: 'View the order', path: `/orders/${d.orderId}` },
    sms:
      d.refunded && d.party === 'buyer'
        ? `Resell: we decided your report about ${d.eventName} in your favour. Your refund is on its way.`
        : undefined,
  }),
};

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderEmail(m: Message, appUrl: string): { text: string; html: string } {
  const url = m.action ? new URL(m.action.path, appUrl).toString() : null;
  const text = [...m.paragraphs, ...(url ? [`${m.action!.label}: ${url}`] : []), '— Resell'].join(
    '\n\n',
  );
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:24px">
<p style="margin:0 0 16px;font-size:18px;font-weight:700">Resell</p>
<h1 style="margin:0 0 16px;font-size:20px">${escape(m.subject)}</h1>
${m.paragraphs.map((p) => `<p style="margin:0 0 12px;line-height:1.5">${escape(p)}</p>`).join('\n')}
${url ? `<p style="margin:20px 0 0"><a href="${escape(url)}" style="display:inline-block;background:#18181b;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">${escape(m.action!.label)}</a></p>` : ''}
</div>
<p style="max-width:520px;margin:12px auto 0;font-size:12px;color:#71717a">You're getting this because of activity on your Resell account.</p>
</body></html>`;
  return { text, html };
}
