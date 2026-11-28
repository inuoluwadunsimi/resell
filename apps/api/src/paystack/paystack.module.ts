import { Module } from '@nestjs/common';
import { PaystackClient } from './paystack.client.js';

@Module({ providers: [PaystackClient], exports: [PaystackClient] })
export class PaystackModule {}
