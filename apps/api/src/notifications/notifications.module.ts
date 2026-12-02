import { Global, Module } from '@nestjs/common';
import { AppConfig } from '../config/config.service.js';
import { NotificationsScheduler } from './notifications.scheduler.js';
import { NotificationsService } from './notifications.service.js';
import { liveTransports, NOTIFICATION_TRANSPORTS } from './transports.js';

@Global()
@Module({
  providers: [
    NotificationsService,
    NotificationsScheduler,
    {
      provide: NOTIFICATION_TRANSPORTS,
      inject: [AppConfig],
      // Without provider keys (development), messages are logged instead of sent.
      useFactory: (config: AppConfig) => {
        const termiiKey = config.get('TERMII_API_KEY');
        return liveTransports({
          resendKey: config.get('RESEND_API_KEY'),
          emailFrom: config.get('EMAIL_FROM'),
          termii: termiiKey
            ? {
                baseUrl: config.get('TERMII_BASE_URL'),
                apiKey: termiiKey,
                senderId: config.get('TERMII_SENDER_ID'),
                channel: config.get('TERMII_CHANNEL'),
              }
            : undefined,
        });
      },
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
