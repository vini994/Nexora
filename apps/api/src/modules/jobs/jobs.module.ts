import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlanningModule } from '../planning/planning.module';
import { WorkspaceIntelligenceModule } from '../workspace-intelligence/workspace-intelligence.module';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { ScheduledNotificationsService } from './scheduled-notifications.service';

import { MeetingsModule } from '../meetings/meetings.module';
import { DocumentsModule } from '../documents/documents.module';
import { GovernanceModule } from '../governance/governance.module';
import { BillingModule } from '../billing/billing.module';

@Module({
  imports: [
    BillingModule,
    GovernanceModule,
    DocumentsModule,
    MeetingsModule,
    AgentsModule,
    IntegrationsModule,
    NotificationsModule,
    PlanningModule,
    WorkspaceIntelligenceModule,
  ],
  controllers: [JobsController],
  providers: [JobsService, ScheduledNotificationsService],
})
export class JobsModule {}
