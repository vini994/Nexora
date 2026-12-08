import { Module } from '@nestjs/common';
import { DatabaseModule } from '@nexora/database';
import { EventsModule } from '@nexora/events';
import { IntegrationsModule } from '@nexora/integrations';
import { ObservabilityModule } from '@nexora/observability';
import { AutomationRuleEngine } from './automation/automation-rule.engine';
import { DigestService } from './digests/digest.service';
import { ProjectsModule } from '../projects/projects.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [ProjectsModule, DatabaseModule, ObservabilityModule, IntegrationsModule, EventsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, AutomationRuleEngine, DigestService],
  exports: [IntegrationsModule, NotificationsService, AutomationRuleEngine, DigestService],
})
export class NotificationsModule {}
