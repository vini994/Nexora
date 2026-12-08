import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '@nexora/common';
import { PrismaService } from '@nexora/database';
import { AuditService } from '../audit/audit.service';
import type { UpdateProfileDto } from './users.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        name: true,
        avatarUrl: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        memberships: {
          where: { status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
          select: {
            id: true,
            role: true,
            status: true,
            tenant: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new AppException('User not found', 'USER_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
      },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        status: true,
        updatedAt: true,
      },
    });

    await this.auditService.record({
      action: 'user.profile_updated',
      actorUserId: userId,
      targetType: 'user',
      targetId: userId,
    });

    return updated;
  }
}
