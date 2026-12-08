import { IntegrationsModule } from '@nexora/integrations';
import { IdentityService } from './identity.service';
import { IdentityController } from './identity.controller';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { SessionsService } from './sessions.service';
import { AuthService } from './auth.service';

@Module({
  imports: [IntegrationsModule],
  controllers: [AuthController, IdentityController],
  providers: [AuthService, SessionsService, IdentityService],
})
export class AuthApiModule {}
