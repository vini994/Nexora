import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { StructuredLoggerService } from '@nexora/observability';

@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly logger: StructuredLoggerService) {}

  onModuleInit(): void {
    this.logger.log('Worker process initialized and ready for background jobs', WorkerService.name);
  }

  onModuleDestroy(): void {
    this.logger.log('Worker process shutting down', WorkerService.name);
  }
}
