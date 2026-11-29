import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { OnModuleDestroy } from '@nestjs/common';
import { StructuredLoggerService } from '@nexora/observability';
import { RedisService } from '@nexora/redis';
import type { Server, Socket } from 'socket.io';
import { PresenceService } from './presence.service';
import { type AuthenticatedSocketUser, RealtimeAuthService } from './realtime-auth.service';

interface SocketWithAuth extends Socket {
  data: {
    auth?: AuthenticatedSocketUser;
  };
}

@WebSocketGateway({
  cors: {
    origin: '*',
    credentials: true,
  },
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  // Dedicated Redis subscriber for pub/sub message distribution across nodes
  private subClient: ReturnType<RedisService['createDuplicateConnection']> | null = null;
  private subscribedChannels = new Set<string>();

  constructor(
    private readonly authService: RealtimeAuthService,
    private readonly presenceService: PresenceService,
    private readonly redisService: RedisService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async afterInit(): Promise<void> {
    try {
      this.subClient = this.redisService.createDuplicateConnection();
      await this.subClient.connect();

      this.subClient.on('message', (channel: string, message: string) => {
        try {
          const parsed = JSON.parse(message) as { event: string; data: unknown };
          // Broadcast to matching room
          this.server.to(channel).emit(parsed.event, parsed.data);
        } catch (err) {
          this.logger.warn(
            `Failed to process redis message on ${channel}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });

      this.logger.log('Realtime Gateway initialized with Redis Pub/Sub', RealtimeGateway.name);
    } catch (err) {
      this.logger.warn(
        `Failed to initialize Redis subscriber: ${err instanceof Error ? err.message : String(err)}`,
        RealtimeGateway.name,
      );
    }
  }

  private async ensureRedisSubscribed(channel: string): Promise<void> {
    if (this.subClient && !this.subscribedChannels.has(channel)) {
      try {
        await this.subClient.subscribe(channel);
        this.subscribedChannels.add(channel);
      } catch (err) {
        this.logger.warn(
          `Failed to subscribe to Redis channel ${channel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  async handleConnection(client: SocketWithAuth): Promise<void> {
    const authHeader = client.handshake.headers.authorization;
    const authPayload = client.handshake.auth as Record<string, unknown> | undefined;
    const token =
      (typeof authPayload?.token === 'string' ? authPayload.token : undefined) ??
      (typeof authHeader === 'string' ? authHeader : undefined);

    const tenantHeader = client.handshake.headers['x-tenant-id'];
    const tenantId =
      (typeof authPayload?.tenantId === 'string' ? authPayload.tenantId : undefined) ??
      (typeof tenantHeader === 'string' ? tenantHeader : undefined);

    const user = await this.authService.authenticate(token, tenantId);
    if (!user) {
      this.logger.warn(
        `Unauthorized WebSocket connection rejected: ${client.id}`,
        RealtimeGateway.name,
      );
      client.emit('error', { code: 'UNAUTHORIZED', message: 'Authentication required' });
      client.disconnect(true);
      return;
    }

    client.data.auth = user;
    this.logger.log(
      `WebSocket connected: ${client.id} (user: ${user.actor.userId}, tenant: ${user.tenant.tenantId})`,
      RealtimeGateway.name,
    );

    // Automatically join tenant room and tenant-wide notification & presence & activities channels
    const tenantRoom = `tenant:${user.tenant.tenantId}`;
    const activitiesRoom = `tenant:${user.tenant.tenantId}:activities`;
    const presenceRoom = `tenant:${user.tenant.tenantId}:presence`;
    const notificationsRoom = `tenant:${user.tenant.tenantId}:user:${user.actor.userId}:notifications`;

    await client.join([tenantRoom, activitiesRoom, presenceRoom, notificationsRoom]);

    await this.ensureRedisSubscribed(activitiesRoom);
    await this.ensureRedisSubscribed(presenceRoom);
    await this.ensureRedisSubscribed(notificationsRoom);

    // Initial presence heartbeat
    await this.presenceService.heartbeat({
      tenantId: user.tenant.tenantId,
      userId: user.actor.userId,
      userName: user.actor.name,
      status: 'ONLINE',
    });

    client.emit('authenticated', {
      userId: user.actor.userId,
      tenantId: user.tenant.tenantId,
    });
  }

  async handleDisconnect(client: SocketWithAuth): Promise<void> {
    const user = client.data.auth;
    if (user) {
      this.logger.log(
        `WebSocket disconnected: ${client.id} (user: ${user.actor.userId})`,
        RealtimeGateway.name,
      );
      await this.presenceService.markOffline(user.tenant.tenantId, user.actor.userId);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subClient) {
      this.logger.log('Closing Realtime Gateway Redis subscriber', RealtimeGateway.name);
      await this.subClient.quit().catch(() => this.subClient?.disconnect());
      this.subClient = null;
    }
  }

  @SubscribeMessage('heartbeat')
  async handleHeartbeat(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody()
    data?: { status?: 'ONLINE' | 'AWAY'; activeResource?: { type: string; id: string } },
  ) {
    const user = client.data.auth;
    if (!user) return { status: 'unauthorized' };

    const presence = await this.presenceService.heartbeat({
      tenantId: user.tenant.tenantId,
      userId: user.actor.userId,
      userName: user.actor.name,
      status: data?.status ?? 'ONLINE',
      activeResource: data?.activeResource,
    });

    return { status: 'ok', presence };
  }

  @SubscribeMessage('subscribe:project')
  async handleSubscribeProject(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody() data: { projectId: string },
  ) {
    const user = client.data.auth;
    if (!user) return { error: 'UNAUTHORIZED' };

    const hasAccess = await this.authService.canAccessProject(
      user.actor,
      user.tenant.tenantId,
      data.projectId,
    );

    if (!hasAccess) {
      return { error: 'FORBIDDEN', message: 'No access to requested project' };
    }

    const taskChannel = `project:${data.projectId}:tasks`;
    const commentChannel = `project:${data.projectId}:comments`;
    const activitiesChannel = `project:${data.projectId}:activities`;

    await client.join([taskChannel, commentChannel, activitiesChannel]);
    await this.ensureRedisSubscribed(taskChannel);
    await this.ensureRedisSubscribed(commentChannel);
    await this.ensureRedisSubscribed(activitiesChannel);

    return { status: 'subscribed', projectId: data.projectId };
  }

  @SubscribeMessage('subscribe:task')
  async handleSubscribeTask(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody() data: { taskId: string },
  ) {
    const user = client.data.auth;
    if (!user) return { error: 'UNAUTHORIZED' };

    const hasAccess = await this.authService.canAccessTask(
      user.actor,
      user.tenant.tenantId,
      data.taskId,
    );

    if (!hasAccess) {
      return { error: 'FORBIDDEN', message: 'No access to requested task' };
    }

    const taskUpdatesChannel = `task:${data.taskId}:updates`;
    const taskCommentsChannel = `entity:TASK:${data.taskId}:comments`;

    await client.join([taskUpdatesChannel, taskCommentsChannel]);
    await this.ensureRedisSubscribed(taskUpdatesChannel);
    await this.ensureRedisSubscribed(taskCommentsChannel);

    return { status: 'subscribed', taskId: data.taskId };
  }

  @SubscribeMessage('unsubscribe')
  async handleUnsubscribe(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody() data: { channel: string },
  ) {
    await client.leave(data.channel);
    return { status: 'unsubscribed', channel: data.channel };
  }
}
