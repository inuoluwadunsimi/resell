import { createHash } from 'node:crypto';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { AppConfig } from '../config/config.service.js';
import { webhookEvents } from '../db/schema/index.js';
import type { Database } from '../db/types.js';
import { PaymentsService, REFERENCE_PREFIX, validSignature } from './payments.service.js';
import { PAYOUT_REFERENCE_PREFIX, PayoutsService } from './payouts.service.js';
import { RefundsService } from './refunds.service.js';

/**
 * Paystack webhooks. The signature is an HMAC-SHA512 of the raw body with our secret key.
 * Deliveries are recorded and deduplicated; the payload is only a hint, and the payment or
 * transfer is re-verified with Paystack before anything moves in the ledger.
 */
@Injectable()
export class PaystackWebhookService {
  private readonly logger = new Logger(PaystackWebhookService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly config: AppConfig,
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
    private readonly refunds: RefundsService,
  ) {}

  async handle(rawBody: Buffer | undefined, signature: string | undefined): Promise<void> {
    const secret = this.config.get('PAYSTACK_SECRET_KEY');
    if (!secret || !rawBody || !signature || !validSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('Invalid signature');
    }
    const body = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      data?: {
        id?: number | string;
        reference?: string;
        status?: string;
        /** Refund events name the refunded charge instead. */
        transaction_reference?: string;
      };
    };
    const event = String(body.event ?? 'unknown');
    // A transfer can go success -> reversed, so its status is part of its identity.
    const identity = [
      body.data?.id ?? body.data?.reference ?? body.data?.transaction_reference,
      body.data?.status,
    ]
      .filter((p) => p !== undefined)
      .join(':');
    const dedupeKey = `paystack:${event}:${identity || createHash('sha256').update(rawBody).digest('hex')}`;

    const [inserted] = await this.db
      .insert(webhookEvents)
      .values({ provider: 'paystack', dedupeKey, event, payload: body })
      .onConflictDoNothing({ target: webhookEvents.dedupeKey })
      .returning();
    const record =
      inserted ??
      (
        await this.db.select().from(webhookEvents).where(eq(webhookEvents.dedupeKey, dedupeKey))
      )[0]!;
    if (record.processedAt) return;

    try {
      const reference = body.data?.reference;
      if (event === 'charge.success' && reference?.startsWith(REFERENCE_PREFIX)) {
        const applied = await this.payments.refresh(reference);
        if (!applied) this.logger.error(`Paystack charge for unknown reference ${reference}`);
      } else if (event.startsWith('transfer.') && reference?.startsWith(PAYOUT_REFERENCE_PREFIX)) {
        const applied = await this.payouts.refresh(reference);
        if (!applied) this.logger.error(`Paystack transfer for unknown reference ${reference}`);
      } else if (
        event.startsWith('refund.') &&
        body.data?.transaction_reference?.startsWith(REFERENCE_PREFIX)
      ) {
        const applied = await this.refunds.refreshForPayment(body.data.transaction_reference);
        if (!applied) {
          this.logger.error(
            `Paystack refund for ${body.data.transaction_reference}, which we never refunded`,
          );
        }
      }
      await this.db
        .update(webhookEvents)
        .set({ processedAt: new Date(), error: null })
        .where(eq(webhookEvents.id, record.id));
    } catch (error) {
      await this.db
        .update(webhookEvents)
        .set({ error: String(error).slice(0, 1000) })
        .where(eq(webhookEvents.id, record.id));
      // A non-2xx makes Paystack retry the delivery.
      throw error;
    }
  }
}
