import { WorkspaceEventSchema, type WorkspaceSocketAuth } from '@nexora/contracts';
import { io } from 'socket.io-client';

export type Room = 'subscribe:project' | 'subscribe:task' | 'subscribe:comments';

export interface WorkspaceConnection {
  subscribe(room: Room, id: string): () => void;
  close(): void;
}

interface RealtimeHandlers {
  invalidate(): void;
  connectionChanged(online: boolean): void;
  sessionInvalidated(): void;
  presenceChanged(userId: string, online: boolean): void;
}

const roomChannels = (room: Room, id: string) =>
  room === 'subscribe:project'
    ? [`project:${id}:tasks`, `project:${id}:comments`, `project:${id}:activities`]
    : room === 'subscribe:task'
      ? [`task:${id}:updates`, `entity:TASK:${id}:comments`]
      : [`entity:${id}:comments`];

export function connectLive(
  origin: string | undefined,
  auth: WorkspaceSocketAuth,
  handlers: RealtimeHandlers,
): WorkspaceConnection {
  if (!origin) return { subscribe: () => () => undefined, close: () => undefined };
  const socket = io(origin, { auth, autoConnect: false, withCredentials: false });
  const subscriptions = new Map<string, { room: Room; id: string; count: number }>();
  const seen = new Set<string>();
  const versions = new Map<string, number>();
  let authenticated = false;
  let closed = false;

  function join(room: Room, id: string) {
    const [entityType, entityId] = id.split(':');
    const data =
      room === 'subscribe:project'
        ? { projectId: id }
        : room === 'subscribe:task'
          ? { taskId: id }
          : { entityType, entityId };
    socket
      .timeout(5_000)
      .emit(room, data, (error: Error | null, ack?: { status?: string; error?: string }) => {
        if (closed || !authenticated) return;
        if (error || ack?.status !== 'subscribed') handlers.invalidate();
        if (!subscriptions.has(`${room}:${id}`)) leave(room, id);
      });
  }

  function leave(room: Room, id: string) {
    for (const channel of roomChannels(room, id)) socket.emit('unsubscribe', { channel });
  }

  socket.on('authenticated', (message: { tenantId?: string; protocolVersion?: number }) => {
    if (message?.tenantId !== auth.tenantId || message.protocolVersion !== 1) {
      authenticated = false;
      socket.disconnect();
      handlers.connectionChanged(false);
      return;
    }
    authenticated = true;
    handlers.connectionChanged(true);
    subscriptions.forEach(({ room, id }) => join(room, id));
    handlers.invalidate();
  });
  socket.on('workspace.event', (payload: unknown) => {
    const event = WorkspaceEventSchema.safeParse(payload);
    if (!authenticated || !event.success || event.data.tenantId !== auth.tenantId) return;
    const { id, resourceId, resourceVersion, type } = event.data;
    if (type === 'presence.update') return;
    if (seen.has(id)) return;
    seen.add(id);
    if (seen.size > 1_000) {
      const oldest = seen.values().next().value;
      if (oldest) seen.delete(oldest);
    }
    if (resourceVersion !== null && resourceId) {
      const key = `${type}:${resourceId}`;
      if ((versions.get(key) ?? 0) >= resourceVersion) return;
      if (versions.size >= 1_000 && !versions.has(key)) versions.clear();
      versions.set(key, resourceVersion);
    }
    handlers.invalidate();
  });
  socket.on(
    'presence.update',
    (message: { tenantId?: unknown; userId?: unknown; status?: unknown }) => {
      if (
        !authenticated ||
        message?.tenantId !== auth.tenantId ||
        typeof message.userId !== 'string'
      )
        return;
      if (message.status === 'ONLINE' || message.status === 'AWAY' || message.status === 'OFFLINE')
        handlers.presenceChanged(message.userId, message.status !== 'OFFLINE');
    },
  );
  socket.on('resync.required', () => {
    if (authenticated) handlers.invalidate();
  });
  socket.on('disconnect', (reason) => {
    authenticated = false;
    if (closed) return;
    handlers.connectionChanged(false);
    if (reason === 'io server disconnect') handlers.sessionInvalidated();
  });
  socket.on('connect_error', () => handlers.connectionChanged(false));
  const heartbeat = window.setInterval(() => {
    if (authenticated) socket.emit('heartbeat', {});
  }, 20_000);
  socket.connect();

  return {
    subscribe(room, id) {
      const key = `${room}:${id}`;
      const existing = subscriptions.get(key);
      if (existing) existing.count++;
      else {
        subscriptions.set(key, { room, id, count: 1 });
        if (authenticated) join(room, id);
      }
      return () => {
        const current = subscriptions.get(key);
        if (!current || --current.count > 0) return;
        subscriptions.delete(key);
        if (authenticated) leave(room, id);
      };
    },
    close() {
      closed = true;
      window.clearInterval(heartbeat);
      subscriptions.clear();
      socket.removeAllListeners();
      socket.disconnect();
    },
  };
}
