import { Body, Controller, ForbiddenException, HttpCode, Post } from '@nestjs/common';
import { Public, SignInService } from '@nestjs/authentication';
import { minutes, Throttle } from '@nestjs/throttler';
import {
  otpRequestSchema,
  otpVerifySchema,
  type OtpRequest,
  type OtpRequestResponse,
  type OtpVerify,
  type OtpVerifyResponse,
} from '@resell/shared';
import { toUserDto, UsersRepository } from '../users/users.repository.js';
import { OtpService } from './otp.service.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly users: UsersRepository,
    private readonly signInService: SignInService,
  ) {}

  /** Sends a one-time code. Signing in and signing up are the same flow. */
  // Generous per-IP limits: Nigerian mobile carriers put many users behind one IP (CGNAT).
  // Per-destination limits are enforced by OtpService.
  @Throttle({ default: { limit: 30, ttl: minutes(15) } })
  @Post('otp/request')
  @HttpCode(202)
  request(@Body({ schema: otpRequestSchema }) body: OtpRequest): Promise<OtpRequestResponse> {
    return this.otp.request(body);
  }

  @Throttle({ default: { limit: 60, ttl: minutes(15) } })
  @Post('otp/verify')
  @HttpCode(200)
  async verify(@Body({ schema: otpVerifySchema }) body: OtpVerify): Promise<OtpVerifyResponse> {
    await this.otp.verify(body);
    const { user, created } = await this.users.findOrCreateByVerifiedContact(
      body.channel,
      body.destination,
    );
    if (user.status !== 'active') {
      throw new ForbiddenException({
        message: 'This account has been suspended',
        errorCode: 'account_suspended',
      });
    }
    await this.signInService.signIn(user.id, { method: `otp:${body.channel}` });
    return { user: toUserDto(user), isNewUser: created };
  }

  @Post('sign-out')
  @HttpCode(204)
  async signOut(): Promise<void> {
    await this.signInService.signOut();
  }
}
