import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { PERMISSIONS, ROLE_CODES, ROLE_PERMISSIONS } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';

@Injectable()
export class RbacSeedService implements OnModuleInit {
  constructor(
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.env.DATABASE_URL) {
      return;
    }

    try {
      await this.syncRbacDefinitions();
    } catch (error) {
      this.logger.warn(
        `RBAC seed skipped (${error instanceof Error ? error.message : 'unknown error'})`,
        RbacSeedService.name,
      );
    }
  }

  async syncRbacDefinitions(): Promise<void> {
    for (const code of ROLE_CODES) {
      await this.prisma.role.upsert({
        where: { code },
        update: { name: code, description: `${code} role` },
        create: { code, name: code, description: `${code} role` },
      });
    }

    for (const code of PERMISSIONS) {
      await this.prisma.permission.upsert({
        where: { code },
        update: { description: `Permission ${code}` },
        create: { code, description: `Permission ${code}` },
      });
    }

    for (const roleCode of ROLE_CODES) {
      const perms = ROLE_PERMISSIONS[roleCode];
      for (const permissionCode of perms) {
        await this.prisma.rolePermission.upsert({
          where: {
            roleCode_permissionCode: {
              roleCode,
              permissionCode,
            },
          },
          update: {},
          create: {
            roleCode,
            permissionCode,
          },
        });
      }
    }
  }
}
