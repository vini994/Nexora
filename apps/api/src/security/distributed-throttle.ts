import { ServiceUnavailableException } from '@nestjs/common';
import { ThrottlerStorageService, type ThrottlerStorage } from '@nestjs/throttler';
import type { AppEnv } from '@nexora/config';
import type { RedisService } from '@nexora/redis';

export class DistributedThrottleStorage implements ThrottlerStorage {
  private readonly local = new ThrottlerStorageService();

  constructor(
    private readonly redis: RedisService,
    private readonly env: AppEnv,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    if (
      this.env.NODE_ENV === 'test' ||
      (!this.redis.isConfigured() && this.env.NODE_ENV === 'development')
    )
      return this.local.increment(key, ttl, limit, blockDuration, throttlerName);
    try {
      const hits = 'nexora:throttle:api:' + key;
      const values = (await this.redis.getClient().eval(
        `
        local block = redis.call('PTTL', KEYS[2])
        if block > 0 then return {tonumber(redis.call('GET', KEYS[1]) or 0), 0, block} end
        local count = redis.call('INCR', KEYS[1])
        if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
        if count > tonumber(ARGV[2]) then
          redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
          block = tonumber(ARGV[3])
        end
        return {count, redis.call('PTTL', KEYS[1]), block}
      `,
        2,
        hits,
        hits + ':blocked',
        ttl,
        limit,
        blockDuration,
      )) as [number, number, number];
      const [totalHits, expiresMs, blockedMs] = values;
      return {
        totalHits,
        timeToExpire: Math.ceil(Math.max(0, expiresMs) / 1000),
        isBlocked: blockedMs > 0,
        timeToBlockExpire: Math.ceil(Math.max(0, blockedMs) / 1000),
      };
    } catch {
      throw new ServiceUnavailableException('Request admission temporarily unavailable');
    }
  }
}
