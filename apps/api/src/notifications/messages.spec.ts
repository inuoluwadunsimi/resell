import { describe, expect, it } from 'vitest';
import { otpEmailHtml } from '../auth/otp-sender.js';
import { messages, renderEmail } from './messages.js';

describe('renderEmail', () => {
  it('builds an absolute action link and a plain-text version', () => {
    const m = messages.orderPaidBuyer({
      orderId: 'o1',
      eventName: 'Burna Live',
      totalKobo: 515000,
    });
    const { text, html } = renderEmail(m, 'https://resell.ng');
    expect(text).toContain('Get your tickets: https://resell.ng/orders/o1');
    expect(html).toContain('href="https://resell.ng/orders/o1"');
    expect(html).toContain('Your tickets for Burna Live');
  });

  it('escapes user-supplied text', () => {
    const m = messages.disputeOpenedAdmin({
      disputeId: 'd1',
      eventName: '<script>alert(1)</script>',
      reason: 'x" onmouseover="y',
    });
    const { html } = renderEmail(m, 'https://resell.ng');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('" onmouseover="');
  });

  it('leaves out the button when there is no action', () => {
    const m = messages.saleReleased({
      orderId: 'o1',
      eventName: 'E',
      payoutKobo: 100,
      toBank: true,
    });
    expect(renderEmail(m, 'https://resell.ng').html).not.toContain('<a href');
  });
});

describe('otpEmailHtml', () => {
  it('shows the code and expiry', () => {
    const html = otpEmailHtml('123456', 10);
    expect(html).toContain('>123456</p>');
    expect(html).toContain('expires in 10 minutes');
  });
});
