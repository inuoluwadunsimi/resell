import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';
import { AppConfig } from './config/config.service.js';

/** Shared HTTP setup for main.ts and e2e tests so they behave identically. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfig);
  app.use(helmet());
  app.enableCors({ origin: config.get('CORS_ORIGINS'), credentials: true });
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
}
