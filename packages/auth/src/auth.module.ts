import { Global, Module } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RbacGuard } from './rbac.guard';
import { RbacSeedService } from './rbac-seed.service';
import { TokenService } from './token.service';

@Global()
@Module({
  providers: [TokenService, JwtAuthGuard, RbacGuard, RbacSeedService],
  exports: [TokenService, JwtAuthGuard, RbacGuard, RbacSeedService],
})
export class AuthModule {}
