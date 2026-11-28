import { Module } from '@nestjs/common';
import { LocalDisk, S3Disk, StorageModule } from '@nestjs/storage';
import { AppConfig } from '../config/config.service.js';

export const TICKETS_DISK = 'tickets';

/**
 * Private file storage. Ticket files are never public: sellers download their own through
 * the API, buyers (M4) only after payment.
 */
@Module({
  imports: [
    StorageModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => {
        if (config.get('STORAGE_DRIVER') === 's3') {
          return {
            default: TICKETS_DISK,
            disks: {
              // Credentials from AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (R2 API token).
              [TICKETS_DISK]: new S3Disk({
                bucket: config.get('S3_TICKETS_BUCKET'),
                endpoint: config.get('S3_ENDPOINT'),
                region: config.get('S3_REGION'),
              }),
            },
          };
        }
        return {
          default: TICKETS_DISK,
          disks: {
            [TICKETS_DISK]: new LocalDisk({ root: `${config.get('STORAGE_ROOT')}/tickets` }),
          },
        };
      },
    }),
  ],
})
export class AppStorageModule {}
