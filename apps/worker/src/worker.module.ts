import { Module } from '@nestjs/common';
import { NexoraConfigModule } from '@nexora/config';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { ObservabilityModule } from '@nexora/observability';
import { RedisModule } from '@nexora/redis';
import { StorageModule } from '@nexora/storage';
import { IntelligenceModule } from '@nexora/intelligence';
import { IntegrationsModule } from '@nexora/integrations';
import { WorkspaceIntelligenceConsumer } from './consumers/workspace-intelligence.consumer';
import { ScheduledJobsService } from './services/scheduled-jobs.service';
import { WorkerService } from './worker.service';
import { TaskEventsConsumer } from './consumers/task-events.consumer';
import { ProjectEventsConsumer } from './consumers/project-events.consumer';
import { ActivityEventsConsumer } from './consumers/activity-events.consumer';
import { DocumentEventsConsumer } from './consumers/document-events.consumer';
import { MeetingEventsConsumer } from './consumers/meeting-events.consumer';
import { IntegrationEventsConsumer } from './consumers/integration-events.consumer';
import { NotificationEventsConsumer } from './consumers/notification-events.consumer';
import { DocumentScanService } from './services/document-scan.service';
import { DocumentProcessorService } from './services/document-processor.service';

@Module({
  imports: [
    NexoraConfigModule.forRoot({ serviceName: 'nexora-worker' }),
    ObservabilityModule,
    DatabaseModule,
    RedisModule,
    EventsModule,
    StorageModule,
    IntelligenceModule,
    IntegrationsModule,
  ],
  providers: [
    WorkerService,
    ScheduledJobsService,
    WorkspaceIntelligenceConsumer,
    TaskEventsConsumer,
    ProjectEventsConsumer,
    ActivityEventsConsumer,
    DocumentEventsConsumer,
    MeetingEventsConsumer,
    IntegrationEventsConsumer,
    NotificationEventsConsumer,
    DocumentProcessorService,
    DocumentScanService,
  ],
})
export class WorkerModule {}
