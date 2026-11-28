import { Inject, Injectable } from '@nestjs/common';
import type { Bank } from '@resell/shared';
import type { Redis } from 'ioredis';
import { PaystackClient } from '../paystack/paystack.client.js';
import { REDIS } from '../redis/redis.module.js';
import { mapPaystackError } from './paystack-errors.js';

const CACHE_KEY = 'paystack:banks:ng:v1';
const CACHE_TTL_SECONDS = 24 * 60 * 60;

@Injectable()
export class BanksService {
  constructor(
    private readonly paystack: PaystackClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async list(): Promise<Bank[]> {
    const cached = await this.redis.get(CACHE_KEY);
    if (cached) return JSON.parse(cached) as Bank[];
    const banks = await this.paystack.listNigerianBanks().catch(mapPaystackError);
    if (banks.length)
      await this.redis.set(CACHE_KEY, JSON.stringify(banks), 'EX', CACHE_TTL_SECONDS);
    return banks;
  }

  async find(code: string): Promise<Bank | undefined> {
    return (await this.list()).find((bank) => bank.code === code);
  }
}
