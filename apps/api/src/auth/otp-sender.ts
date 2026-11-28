import { Logger } from '@nestjs/common';
import type { OtpChannel } from '@resell/shared';
import { fetchJson } from '../common/http.js';

export interface OtpSender {
  send(destination: string, code: string, ttlMinutes: number): Promise<void>;
}

export const OTP_SENDERS = Symbol('OTP_SENDERS');
export type OtpSenders = Record<OtpChannel, OtpSender>;

const smsText = (code: string, ttlMinutes: number) =>
  `Your Resell code is ${code}. It expires in ${ttlMinutes} minutes. Never share it with anyone.`;

export class ResendEmailSender implements OtpSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(destination: string, code: string, ttlMinutes: number): Promise<void> {
    await fetchJson('resend', 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        from: this.from,
        to: [destination],
        subject: `${code} is your Resell sign-in code`,
        text: `${smsText(code, ttlMinutes)}\n\nIf you didn't request this, you can ignore this email.`,
        html: `<p>Your Resell sign-in code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It expires in ${ttlMinutes} minutes. Never share it with anyone.</p><p style="color:#71717a">If you didn't request this, you can ignore this email.</p>`,
      }),
    });
  }
}

export class TermiiSmsSender implements OtpSender {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly senderId: string,
    private readonly channel: 'dnd' | 'generic',
  ) {}

  async send(destination: string, code: string, ttlMinutes: number): Promise<void> {
    await fetchJson('termii', `${this.baseUrl}/api/sms/send`, {
      method: 'POST',
      body: JSON.stringify({
        api_key: this.apiKey,
        to: destination.replace(/^\+/, ''),
        from: this.senderId,
        sms: smsText(code, ttlMinutes),
        type: 'plain',
        channel: this.channel,
      }),
    });
  }
}

/** Development only: prints codes to the log instead of sending them. */
export class LogOtpSender implements OtpSender {
  private readonly logger = new Logger('OtpSender');

  constructor(private readonly channel: OtpChannel) {}

  async send(destination: string, code: string): Promise<void> {
    this.logger.warn(`[dev] ${this.channel} code for ${destination}: ${code}`);
  }
}
