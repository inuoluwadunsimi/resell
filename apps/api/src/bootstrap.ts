import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppConfig } from './config/config.service.js';

/** Shared HTTP setup for main.ts and e2e tests so they behave identically. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfig);
  const origins = config.get('CORS_ORIGINS');
  (app as NestExpressApplication).set('trust proxy', config.get('TRUST_PROXY'));
  app.useSecurityHeaders();
  app.enableCsrfProtection({ trustedOrigins: origins });
  app.enableCors({ origin: origins, credentials: true });
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
}
