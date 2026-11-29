import { Injectable } from '@nestjs/common';
import type { UserPresence } from '@nexora/contracts';
import { RedisService } from '@nexora/redis';

export interface HeartbeatInput {
  tenantId: string;
  userId: string;
  userName?: string;
  status?: 'ONLINE' | 'AWAY' | 'OFFLINE';
  activeResource?: {
    type: string;
    id: string;
  };
}

@Injectable()
export class PresenceService {
  // Presence keys expire in 60s if no heartbeat received
  private readonly PRESENCE_TTL_SECONDS = 60;

  constructor(private readonly redis: RedisService) {}

  private key(tenantId: string, userId: string): string {
    return `presence:${tenantId}:${userId}`;
  }

  async heartbeat(input: HeartbeatInput): Promise<UserPresence> {
    const presence: UserPresence = {
      tenantId: input.tenantId,
      userId: input.userId,
      userName: input.userName,
      status: input.status ?? 'ONLINE',
      lastSeenAt: new Date().toISOString(),
      activeResource: input.activeResource,
    };

    const redisKey = this.key(input.tenantId, input.userId);
    await this.redis.set(redisKey, JSON.stringify(presence), this.PRESENCE_TTL_SECONDS);

    // Also publish presence update to tenant's presence channel
    await this.redis.publish(
      `tenant:${input.tenantId}:presence`,
      JSON.stringify({
        event: 'presence.update',
        data: presence,
      }),
    );

    return presence;
  }

  async markOffline(tenantId: string, userId: string): Promise<void> {
    const redisKey = this.key(tenantId, userId);
    await this.redis.del(redisKey);

    const offlineNotice: UserPresence = {
      tenantId,
      userId,
      status: 'OFFLINE',
      lastSeenAt: new Date().toISOString(),
    };

    await this.redis.publish(
      `tenant:${tenantId}:presence`,
      JSON.stringify({
        event: 'presence.update',
        data: offlineNotice,
      }),
    );
  }

  async getPresence(tenantId: string, userId: string): Promise<UserPresence | null> {
    const redisKey = this.key(tenantId, userId);
    const data = await this.redis.get(redisKey);
    if (!data) return null;
    try {
      return JSON.parse(data) as UserPresence;
    } catch {
      return null;
    }
  }
}
