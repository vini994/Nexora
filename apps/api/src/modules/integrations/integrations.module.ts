import { Module } from '@nestjs/common';
import { IntegrationsModule as CoreIntegrationsModule } from '@nexora/integrations';
import { IntegrationsController } from './integrations.controller';
import { IntegrationsService } from './integrations.service';

@Module({
  imports: [CoreIntegrationsModule],
  controllers: [IntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
