import { Module } from '@nestjs/common';
import { AppConfig } from '../config/config.service.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { DrizzleSessionStore } from './drizzle-session.store.js';
import {
  LogOtpSender,
  OTP_SENDERS,
  ResendEmailSender,
  TermiiSmsSender,
  type OtpSenders,
} from './otp-sender.js';
import { OtpService } from './otp.service.js';
import { SessionAuth } from './session-auth.provider.js';
import './auth-types.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    SessionAuth,
    DrizzleSessionStore,
    OtpService,
    {
      provide: OTP_SENDERS,
      inject: [AppConfig],
      // Without provider keys (development/test), codes are logged instead of sent.
      // Production config validation guarantees the keys are set there.
      useFactory: (config: AppConfig): OtpSenders => {
        const resendKey = config.get('RESEND_API_KEY');
        const from = config.get('EMAIL_FROM');
        const termiiKey = config.get('TERMII_API_KEY');
        return {
          email:
            resendKey && from ? new ResendEmailSender(resendKey, from) : new LogOtpSender('email'),
          sms: termiiKey
            ? new TermiiSmsSender(
                config.get('TERMII_BASE_URL'),
                termiiKey,
                config.get('TERMII_SENDER_ID'),
                config.get('TERMII_CHANNEL'),
              )
            : new LogOtpSender('sms'),
        };
      },
    },
  ],
})
export class AuthModule {}
