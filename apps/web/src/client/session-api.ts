import {
  NexoraApiClient,
  NexoraApiError,
  WorkspaceContextChangedError,
  type Operations,
} from '@nexora/api-client';
import { roleHasPermission } from '@nexora/contracts';
import type { Session, User, Member, Permission, Role } from '@/shared/model';
import { ApiError, apiError } from './errors';
import { readOrigin } from './environment';
import { sessionEvents } from './session-events';

function tokenClaims(token: string): { sid?: string; exp?: number } {
  const encoded = token.split('.')[1];
  if (!encoded) return {};
  try {
    const claims: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof claims !== 'object' || claims === null) return {};
    return {
      sid: 'sid' in claims && typeof claims.sid === 'string' ? claims.sid : undefined,
      exp: 'exp' in claims && typeof claims.exp === 'number' ? claims.exp : undefined,
    };
  } catch {
    return {};
  }
}

export function member(id: string, name: string, role: Role): Member {
  return {
    id,
    name,
    role,
    color: 'violet',
    initials: name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0))
      .join('')
      .toUpperCase(),
  };
}

function profile(
  row: Operations['UsersController_getMe']['output'],
  tenantId: string | null | undefined,
): User {
  const tenants = row.memberships
    .filter(({ status, tenant }) => status === 'ACTIVE' && tenant.status === 'ACTIVE')
    .map(({ tenant, role }) => ({ id: tenant.id, name: tenant.name, role }));
  const current = tenants.find((tenant) => tenant.id === tenantId);
  const permissions: Permission[] = [];
  if (current) {
    const controls = [
      'project.read',
      'project.create',
      'project.update',
      'project.delete',
      'task.read',
      'task.create',
      'task.update',
      'task.delete',
      'document.read',
      'document.upload',
      'document.delete',
      'agent.execute',
      'agent.approve',
      'ai.query',
      'ai.risk_analysis',
      'ai.manage_budget',
      'membership.read',
      'membership.manage',
      'meeting.read',
      'meeting.create',
      'meeting.process',
      'meeting.update',
      'meeting.delete',
      'comment.read',
      'comment.create',
      'comment.update',
      'comment.delete',
      'activity.read',
      'audit.read',
      'integration.read',
      'integration.manage',
      'tenant.read',
      'tenant.manage',
    ] as const;
    for (const permission of controls) {
      if (roleHasPermission(current.role, permission)) permissions.push(permission);
    }
  }
  return {
    ...member(row.id, row.name, current?.role ?? 'VIEWER'),
    email: row.email,
    emailVerified: Boolean(row.emailVerifiedAt),
    tenantId: current?.id ?? '',
    tenants,
    permissions,
  };
}

export function createSessionApi(origin: string | undefined) {
  let client: NexoraApiClient | undefined;
  let refreshFlight: Promise<Session> | undefined;

  function getClient() {
    if (client) return client;
    try {
      const configuredOrigin = readOrigin(origin);
      if (!configuredOrigin) throw new TypeError();
      client = new NexoraApiClient({ origin: configuredOrigin });
      return client;
    } catch {
      throw new ApiError(
        'CONFIGURATION_REQUIRED',
        'Set VITE_NEXORA_API_ORIGIN to a trusted API origin to connect this workspace.',
        '',
        501,
      );
    }
  }

  async function perform<T>(
    operation: (api: NexoraApiClient) => Promise<T>,
    protectedRequest = true,
  ): Promise<T> {
    const api = getClient();
    try {
      return await operation(api);
    } catch (error) {
      if (protectedRequest && error instanceof NexoraApiError && error.status === 401) {
        api.setAccessToken(undefined);
        sessionEvents.dispatchEvent(new Event('signed-out'));
      }
      if (error instanceof TypeError) {
        throw new ApiError(
          'NETWORK_ERROR',
          'Could not reach the workspace. Check your connection.',
          '',
          0,
        );
      }
      throw apiError(error);
    }
  }

  const me = (signal?: AbortSignal) =>
    perform(async (api) =>
      profile(await api.request('UsersController_getMe', {}, { signal }), api.tenantId),
    );

  async function currentSession(api: NexoraApiClient): Promise<Session> {
    const token = api.accessToken;
    if (!token) throw new ApiError('INVALID_SESSION', 'Please sign in.', '', 401);
    const user = await me();
    if (api.accessToken !== token) throw new WorkspaceContextChangedError();
    if (api.tenantId && user.tenantId !== api.tenantId) {
      throw new ApiError(
        'WORKSPACE_UNAVAILABLE',
        'This workspace is no longer accessible.',
        '',
        403,
      );
    }
    const expiry = tokenClaims(token).exp;
    return {
      user,
      token,
      expiresAt: new Date(expiry ? expiry * 1000 : Date.now() + 5 * 60_000).toISOString(),
    };
  }

  function refresh(): Promise<Session> {
    return (refreshFlight ??= perform(async (api) => {
      try {
        await api.refresh();
      } catch (error) {
        if (!(error instanceof WorkspaceContextChangedError) || !api.accessToken) throw error;
        sessionEvents.dispatchEvent(new Event('workspace-changed'));
      }
      return await currentSession(api);
    }).finally(() => {
      refreshFlight = undefined;
    }));
  }

  return {
    perform,
    api: {
      refresh,
      me,
      login: (
        { email, password, name }: { email: string; password: string; name?: string },
        register = false,
      ) =>
        perform(async (api) => {
          if (register) await api.register({ email, password, name: name ?? '' });
          else await api.login({ email, password });
          return await currentSession(api);
        }, false),
      switchTenant: (tenantId: string) =>
        perform(async (api) => {
          if (refreshFlight) await refreshFlight;
          await api.switchTenant(tenantId);
          try {
            return await currentSession(api);
          } catch (error) {
            sessionEvents.dispatchEvent(new Event('session-recheck'));
            throw error;
          }
        }),
      logout: () =>
        perform(async (api) => {
          if (refreshFlight) await refreshFlight;
          const id = tokenClaims(api.accessToken ?? '').sid;
          if (!id)
            throw new ApiError(
              'INVALID_SESSION',
              'The current session could not be verified.',
              '',
              401,
            );
          await api.request('AuthController_revoke', { path: { id } });
          api.setAccessToken(undefined);
        }),
      sessions: (signal?: AbortSignal) =>
        perform(async (api) => {
          const current = tokenClaims(api.accessToken ?? '').sid;
          const rows = await api.request('AuthController_list', {}, { signal });
          return rows.map((row) => ({
            id: row.id,
            current: row.id === current,
            lastActive: row.usedAt,
            label: row.id === current ? 'This session' : 'Session ' + row.id.slice(0, 8),
          }));
        }),
      revoke: (id: string) =>
        perform((api) => api.request('AuthController_revoke', { path: { id } })),
    },
    identity: {
      reload: () => perform(currentSession),
      requestReset: (email: string) =>
        perform(
          (api) => api.request('IdentityController_requestReset', { body: { email } }),
          false,
        ),
      resetPassword: (token: string, password: string) =>
        perform(async (api) => {
          await api.request('IdentityController_reset', { body: { token, password } });
          api.setAccessToken(undefined);
          sessionEvents.dispatchEvent(new Event('signed-out'));
        }, false),
      requestVerification: () =>
        perform((api) => api.request('IdentityController_sendVerification')),
      verifyEmail: (token: string) =>
        perform((api) => api.request('IdentityController_verify', { body: { token } })),
      createWorkspace: (name: string) =>
        perform(
          async (api) =>
            (await api.request('TenantsController_create', { body: { name } })).tenant.id,
        ),
      acceptInvitation: (token: string) =>
        perform(
          async (api) =>
            (await api.request('IdentityController_accept', { body: { token } })).tenantId,
        ),
      invite: (body: { email: string; role: 'MANAGER' | 'MEMBER' | 'VIEWER' }) =>
        perform((api) => api.request('IdentityController_invite', { body })),
    },
  };
}
