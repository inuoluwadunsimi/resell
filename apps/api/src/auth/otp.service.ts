import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  OTP_CODE_LENGTH,
  type OtpRequest,
  type OtpRequestResponse,
  type OtpVerify,
} from '@resell/shared';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/config.service.js';
import { REDIS } from '../redis/redis.module.js';
import { OTP_SENDERS, type OtpSenders } from './otp-sender.js';

export const OTP_LIMITS = {
  /** Seconds between two codes for one destination. */
  resendCooldown: 60,
  /** Codes per destination per hour. */
  maxPerHour: 5,
  /** Wrong guesses before a code is invalidated. */
  maxAttempts: 5,
} as const;

// KEYS[1] code hash. ARGV[1] max attempts.
// Missing -> {}. Over the limit -> deletes it, returns { attempts }. Otherwise { attempts, hash }.
const CHECK_ATTEMPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return {} end
local attempts = redis.call('HINCRBY', KEYS[1], 'attempts', 1)
if attempts > tonumber(ARGV[1]) then
  redis.call('DEL', KEYS[1])
  return { attempts }
end
return { attempts, redis.call('HGET', KEYS[1], 'hash') }
`;

function tooMany(message: string, retryAfterSeconds: number, errorCode: string): HttpException {
  return new HttpException(
    { statusCode: 429, message, errorCode, retryAfterSeconds: Math.max(retryAfterSeconds, 1) },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(OTP_SENDERS) private readonly senders: OtpSenders,
    private readonly config: AppConfig,
  ) {}

  async request({ channel, destination }: OtpRequest): Promise<OtpRequestResponse> {
    const keys = this.keys(channel, destination);
    const ttl = this.config.get('OTP_TTL_SECONDS');

    const accepted = await this.redis.set(
      keys.cooldown,
      '1',
      'EX',
      OTP_LIMITS.resendCooldown,
      'NX',
    );
    if (!accepted) {
      throw tooMany(
        'Please wait before requesting another code',
        await this.redis.ttl(keys.cooldown),
        'otp_cooldown',
      );
    }

    const [[, sentThisHour]] = (await this.redis
      .multi()
      .incr(keys.hourly)
      .expire(keys.hourly, 3600, 'NX')
      .exec()) as [[null, number], [null, number]];
    if (sentThisHour > OTP_LIMITS.maxPerHour) {
      throw tooMany(
        'Too many codes requested. Try again later',
        await this.redis.ttl(keys.hourly),
        'otp_hourly_limit',
      );
    }

    const code = randomInt(0, 10 ** OTP_CODE_LENGTH)
      .toString()
      .padStart(OTP_CODE_LENGTH, '0');
    await this.redis
      .multi()
      .del(keys.code)
      .hset(keys.code, { hash: this.hash(keys.id, code), attempts: 0 })
      .expire(keys.code, ttl)
      .exec();

    try {
      await this.senders[channel].send(destination, code, Math.round(ttl / 60));
    } catch (error) {
      this.logger.error(
        `Failed to send ${channel} code`,
        error instanceof Error ? error.stack : error,
      );
      // Let the user retry right away; the failed send didn't reach them.
      await this.redis.del(keys.code, keys.cooldown);
      throw new ServiceUnavailableException("We couldn't send your code. Please try again.");
    }

    return { resendAfterSeconds: OTP_LIMITS.resendCooldown, expiresInSeconds: ttl };
  }

  /** Resolves when the code is correct; it can then never be used again. Throws otherwise. */
  async verify({ channel, destination, code }: OtpVerify): Promise<void> {
    const keys = this.keys(channel, destination);
    const result = (await this.redis.eval(CHECK_ATTEMPT, 1, keys.code, OTP_LIMITS.maxAttempts)) as
      [] | [number] | [number, string];

    if (result.length === 0) {
      throw new BadRequestException({
        message: 'This code has expired. Request a new one.',
        errorCode: 'otp_expired',
      });
    }
    const [attempts, storedHash] = result;
    if (storedHash === undefined) {
      throw tooMany('Too many wrong attempts. Request a new code.', 1, 'otp_attempts_exceeded');
    }

    const expected = Buffer.from(storedHash, 'hex');
    const actual = Buffer.from(this.hash(keys.id, code), 'hex');
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new BadRequestException({
        message: 'Incorrect code',
        errorCode: 'otp_invalid',
        attemptsRemaining: Math.max(OTP_LIMITS.maxAttempts - attempts, 0),
      });
    }

    // Single use: of two concurrent correct submissions, only the one that deletes the key wins.
    if ((await this.redis.del(keys.code)) !== 1) {
      throw new BadRequestException({
        message: 'This code has already been used. Request a new one.',
        errorCode: 'otp_expired',
      });
    }
  }

  private keys(channel: string, destination: string) {
    const id = `${channel}:${destination}`;
    return {
      id,
      code: `otp:code:${id}`,
      cooldown: `otp:cooldown:${id}`,
      hourly: `otp:hourly:${id}`,
    };
  }

  private hash(id: string, code: string): string {
    return createHmac('sha256', this.config.get('OTP_SECRET'))
      .update(`${id}:${code}`)
      .digest('hex');
  }
}
