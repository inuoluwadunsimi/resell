import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AppConfig } from '../config/config.service.js';
import * as schema from './schema/index.js';

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        db: drizzle({
          connection: { connectionString: config.get('DATABASE_URL'), max: 10 },
          schema,
          casing: 'snake_case',
        }),
      }),
    }),
  ],
})
export class DatabaseModule {}
