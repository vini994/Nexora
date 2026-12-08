import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { BackgroundJobsService } from './background-jobs.service';
import { OutboxService } from './outbox.service';

import { EntitlementService } from './entitlement.service';
import { AiMeterService } from './ai-meter.service';

@Global()
@Module({
  providers: [
    PrismaService,
    OutboxService,
    BackgroundJobsService,
    EntitlementService,
    AiMeterService,
  ],
  exports: [
    PrismaService,
    OutboxService,
    BackgroundJobsService,
    EntitlementService,
    AiMeterService,
  ],
})
export class DatabaseModule {}
