import { type INestApplicationContext, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { RedisService } from '@nexora/redis';
import { createAdapter } from '@socket.io/redis-adapter';
import type { ServerOptions } from 'socket.io';

type RedisConnection = ReturnType<RedisService['createDuplicateConnection']>;

@Injectable()
export class RedisIoAdapter extends IoAdapter implements OnModuleDestroy {
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient?: RedisConnection;
  private subClient?: RedisConnection;

  constructor(
    appOrHttpServer: INestApplicationContext | undefined,
    private readonly redisService: RedisService,
  ) {
    super(appOrHttpServer);
  }

  async connectToRedis(): Promise<void> {
    this.pubClient = this.redisService.createDuplicateConnection();
    this.subClient = this.redisService.createDuplicateConnection();

    await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
    this.adapterConstructor = createAdapter(this.pubClient, this.subClient);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pubClient) {
      await this.pubClient.quit().catch(() => this.pubClient?.disconnect());
    }
    if (this.subClient) {
      await this.subClient.quit().catch(() => this.subClient?.disconnect());
    }
  }

  override createIOServer(port: number, options?: ServerOptions): unknown {
    const server: unknown = super.createIOServer(port, options);
    if (
      this.adapterConstructor &&
      typeof (server as { adapter?: unknown }).adapter === 'function'
    ) {
      (server as { adapter: (adapter: unknown) => void }).adapter(this.adapterConstructor);
    }
    return server;
  }
}
