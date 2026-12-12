import { createHash } from 'node:crypto';
import {
  WorkspaceEventSchema,
  WORKSPACE_PROTOCOL_VERSION,
  WORKSPACE_EVENT_NAME,
  type WorkspaceSocketIdentity,
  type WorkspaceSocketResync,
} from '@nexora/contracts';
import type { IncomingMessage } from 'node:http';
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

const validResourceId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
import { type AuthenticatedSocketUser, RealtimeAuthService } from './realtime-auth.service';

interface SocketWithAuth extends Socket {
  data: {
    auth?: AuthenticatedSocketUser;
  };
}

function allowedOrigin(origin: string) {
  return (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((entry) => entry.trim())
    .includes(origin);
}

@WebSocketGateway({
  maxHttpBufferSize: 32768,
  allowRequest: (
    request: IncomingMessage,
    callback: (error: string | null, allowed: boolean) => void,
  ) => {
    const origin = request.headers.origin;
    callback(null, !origin || allowedOrigin(origin));
  },
  cors: {
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allowed: boolean) => void,
    ) => callback(null, Boolean(origin && allowedOrigin(origin))),
    credentials: false,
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

      let reconnecting = false;
      this.subClient.on('reconnecting', () => {
        reconnecting = true;
      });
      this.subClient.on('ready', () => {
        if (!reconnecting) return;
        reconnecting = false;
        // Redis can miss events while disconnected. Clients re-subscribe and fetch REST snapshots.
        this.server.emit('resync.required', {
          protocolVersion: WORKSPACE_PROTOCOL_VERSION,
          reason: 'BROKER_RECONNECTED',
        } satisfies WorkspaceSocketResync);
      });
      this.subClient.on('message', (channel: string, message: string) => {
        void this.deliverAuthorized(channel, message).catch(() =>
          this.logger.warn('Redis room delivery failed', RealtimeGateway.name),
        );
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

  private async authenticate(client: SocketWithAuth) {
    const authHeader = client.handshake.headers.authorization;
    const authPayload = client.handshake.auth as Record<string, unknown> | undefined;
    const token =
      (typeof authPayload?.token === 'string' ? authPayload.token : undefined) ??
      (typeof authHeader === 'string' ? authHeader : undefined);

    const tenantHeader = client.handshake.headers['x-tenant-id'];
    const tenantId =
      (typeof authPayload?.tenantId === 'string' ? authPayload.tenantId : undefined) ??
      (typeof tenantHeader === 'string' ? tenantHeader : undefined);

    return this.authService.authenticate(token, tenantId);
  }

  private async currentUser(client: SocketWithAuth) {
    if (!client.data.auth) return null;
    const user = await this.authenticate(client);
    if (!user) client.disconnect(true);
    return user;
  }

  private async deliverAuthorized(channel: string, message: string) {
    const parsed = JSON.parse(message) as {
      event: string;
      data?: {
        tenantId?: string;
        projectId?: string;
        id?: string;
        activityId?: string;
        commentId?: string;
        userId?: string;
        version?: number;
        entityId?: string;
        entityType?: string;
      };
    };
    const [scope, id, resource, recipient] = channel.split(':');
    const data = parsed.data;
    if (!data) return;
    const hasTask = parsed.event.startsWith('task.');
    const projectId =
      scope === 'project'
        ? id
        : (data.projectId ?? (data.entityType === 'PROJECT' ? data.entityId : undefined));
    const taskId =
      scope === 'task'
        ? id
        : scope === 'entity' && id === 'TASK'
          ? resource
          : hasTask
            ? data.id
            : data.entityType === 'TASK'
              ? data.entityId
              : undefined;
    const idempotencyId = createHash('sha256').update(message).digest('hex');
    // Each gateway consumes the Redis publication. Emit only to its local sockets.
    const recipients = this.server.sockets.adapter.rooms.get(channel);
    for (const socketId of [...(recipients ?? [])]) {
      const socket = this.server.sockets.sockets.get(socketId);
      if (!socket) continue;
      const user = await this.currentUser(socket);
      if (
        !user ||
        (scope === 'tenant' && id !== user.tenant.tenantId) ||
        (data.tenantId && data.tenantId !== user.tenant.tenantId) ||
        (scope === 'tenant' && resource === 'user' && recipient !== user.actor.userId)
      )
        continue;
      if (
        scope === 'tenant' &&
        resource === 'activities' &&
        !projectId &&
        !taskId &&
        user.tenant.role !== 'OWNER' &&
        user.tenant.role !== 'ADMIN'
      )
        continue;
      if (
        projectId &&
        !(await this.authService.canAccessProject(user.actor, user.tenant.tenantId, projectId))
      )
        continue;
      if (
        taskId &&
        !(await this.authService.canAccessTask(user.actor, user.tenant.tenantId, taskId))
      )
        continue;
      if (parsed.event.startsWith('comment.')) {
        const targetType = scope === 'entity' ? id : data.entityType;
        const targetId = scope === 'entity' ? resource : data.entityId;
        if (
          !targetType ||
          !targetId ||
          !(await this.authService.canReadComments(
            user.actor,
            user.tenant.tenantId,
            targetType,
            targetId,
          ))
        )
          continue;
      }
      if (!socket.rooms.has(channel)) continue;
      const workspace = WorkspaceEventSchema.safeParse({
        version: WORKSPACE_PROTOCOL_VERSION,
        id: idempotencyId,
        type: parsed.event,
        tenantId: user.tenant.tenantId,
        projectId: projectId ?? null,
        resourceId: data.activityId ?? data.commentId ?? data.id ?? data.userId ?? null,
        resourceVersion: data.version ?? null,
      });
      if (workspace.success) socket.emit(WORKSPACE_EVENT_NAME, workspace.data);
      socket.emit(parsed.event, parsed.data);
    }
  }

  async handleConnection(client: SocketWithAuth): Promise<void> {
    const user = await this.authenticate(client);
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
      protocolVersion: WORKSPACE_PROTOCOL_VERSION,
      resyncRequired: true,
    } satisfies WorkspaceSocketIdentity);
  }

  async handleDisconnect(client: SocketWithAuth): Promise<void> {
    const user = client.data.auth;
    if (user) {
      this.logger.log(
        `WebSocket disconnected: ${client.id} (user: ${user.actor.userId})`,
        RealtimeGateway.name,
      );
      // TTL handles disconnects across replicas without clearing another open tab.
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
    const user = await this.currentUser(client);
    if (!user) return { status: 'unauthorized' };

    const resource = data?.activeResource;
    const authorized =
      typeof resource?.id === 'string' &&
      validResourceId.test(resource.id) &&
      (resource.type === 'TASK'
        ? await this.authService.canAccessTask(user.actor, user.tenant.tenantId, resource.id)
        : resource.type === 'PROJECT' &&
          (await this.authService.canAccessProject(user.actor, user.tenant.tenantId, resource.id)));
    const presence = await this.presenceService.heartbeat({
      tenantId: user.tenant.tenantId,
      userId: user.actor.userId,
      userName: user.actor.name,
      status: data?.status === 'AWAY' ? 'AWAY' : 'ONLINE',
      activeResource: authorized ? resource : undefined,
    });

    return { status: 'ok', presence };
  }

  @SubscribeMessage('subscribe:project')
  async handleSubscribeProject(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody() data: { projectId: string },
  ) {
    const user = await this.currentUser(client);
    if (!user) return { error: 'UNAUTHORIZED' };

    if (typeof data?.projectId !== 'string' || !validResourceId.test(data.projectId))
      return { error: 'INVALID_RESOURCE_ID' };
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
    const user = await this.currentUser(client);
    if (!user) return { error: 'UNAUTHORIZED' };

    if (typeof data?.taskId !== 'string' || !validResourceId.test(data.taskId))
      return { error: 'INVALID_RESOURCE_ID' };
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

  @SubscribeMessage('subscribe:comments')
  async subscribeComments(
    @ConnectedSocket() client: SocketWithAuth,
    @MessageBody() data: { entityType: string; entityId: string },
  ) {
    const user = await this.currentUser(client);
    if (!user) return { error: 'UNAUTHORIZED' };
    if (typeof data?.entityId !== 'string' || !validResourceId.test(data.entityId))
      return { error: 'INVALID_RESOURCE_ID' };
    if (
      !(await this.authService.canReadComments(
        user.actor,
        user.tenant.tenantId,
        data.entityType,
        data.entityId,
      ))
    )
      return { error: 'FORBIDDEN' };
    const channel = `entity:${data.entityType}:${data.entityId}:comments`;
    await client.join(channel);
    await this.ensureRedisSubscribed(channel);
    return { status: 'subscribed' };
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
