import { Module } from '@nestjs/common';
import { StorageModule } from '@nexora/storage';
import { AuditModule } from '../audit/audit.module';
import { GovernanceController } from './governance.controller';
import { GovernanceService } from './governance.service';

@Module({
  imports: [StorageModule, AuditModule],
  controllers: [GovernanceController],
  providers: [GovernanceService],
  exports: [GovernanceService],
})
export class GovernanceModule {}
