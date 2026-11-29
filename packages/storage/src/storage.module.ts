import { Global, Module } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { ObservabilityModule } from '@nexora/observability';
import { STORAGE_SERVICE_TOKEN } from './storage.interface';
import { S3StorageService } from './s3-storage.service';
import { MemoryStorageService } from './memory-storage.service';

@Global()
@Module({
  imports: [ObservabilityModule],
  providers: [
    S3StorageService,
    MemoryStorageService,
    {
      provide: STORAGE_SERVICE_TOKEN,
      inject: [APP_ENV_TOKEN, S3StorageService, MemoryStorageService],
      useFactory: (
        env: AppEnv,
        s3Storage: S3StorageService,
        memoryStorage: MemoryStorageService,
      ) => {
        return env.STORAGE_DRIVER === 'memory' ? memoryStorage : s3Storage;
      },
    },
  ],
  exports: [STORAGE_SERVICE_TOKEN, S3StorageService, MemoryStorageService],
})
export class StorageModule {}
