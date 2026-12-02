import { Logger } from '@nestjs/common';
import { fetchJson } from '../common/http.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface NotificationTransports {
  email(message: EmailMessage): Promise<void>;
  sms(to: string, text: string): Promise<void>;
}

export const NOTIFICATION_TRANSPORTS = Symbol('NOTIFICATION_TRANSPORTS');

export function liveTransports(opts: {
  resendKey?: string;
  emailFrom?: string;
  termii?: { baseUrl: string; apiKey: string; senderId: string; channel: 'dnd' | 'generic' };
}): NotificationTransports {
  const logger = new Logger('Notifications');
  return {
    async email(m) {
      if (!opts.resendKey || !opts.emailFrom) {
        logger.log(`[dev] email to ${m.to}: ${m.subject}`);
        return;
      }
      await fetchJson('resend', 'https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.resendKey}` },
        body: JSON.stringify({
          from: opts.emailFrom,
          to: [m.to],
          subject: m.subject,
          text: m.text,
          html: m.html,
        }),
      });
    },
    async sms(to, text) {
      if (!opts.termii) {
        logger.log(`[dev] sms to ${to}: ${text}`);
        return;
      }
      const t = opts.termii;
      await fetchJson('termii', `${t.baseUrl}/api/sms/send`, {
        method: 'POST',
        body: JSON.stringify({
          api_key: t.apiKey,
          to: to.replace(/^\+/, ''),
          from: t.senderId,
          sms: text,
          type: 'plain',
          channel: t.channel,
        }),
      });
    },
  };
}
