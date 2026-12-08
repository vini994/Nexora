import { routes, type Operations, type Schemas } from './operations.generated.js';

export type { Operations, Schemas };
export type OperationId = keyof Operations;
export type ApiErrorBody = Schemas['ApiErrorResponse'];
type RequestInput = { path?: object; query?: object; headers?: object; body?: unknown };
type RequestArgs<K extends OperationId> =
  Record<never, never> extends Operations[K]['input']
    ? [input?: Operations[K]['input'], options?: { signal?: AbortSignal }]
    : [input: Operations[K]['input'], options?: { signal?: AbortSignal }];

export class NexoraApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
    readonly validation: ApiErrorBody['error']['validation'],
    readonly details?: unknown,
    readonly retryAfter: string | null = null,
  ) {
    super(message);
    this.name = 'NexoraApiError';
  }
}

export class WorkspaceContextChangedError extends Error {
  constructor() {
    super('The authenticated workspace changed while this request was in progress');
    this.name = 'WorkspaceContextChangedError';
  }
}

export interface NexoraApiClientOptions {
  /** Trusted HTTP(S) API origin. */
  origin: string;
  fetch?: typeof fetch;
  accessToken?: string;
  tenantId?: string | null;
}

export class NexoraApiClient {
  private readonly origin: string;
  private readonly send: typeof fetch;
  private token: string | undefined;
  private workspace: string | null | undefined;
  private revision = 0;
  private refreshFlight?: Promise<string>;
  private switching = false;

  constructor(options: NexoraApiClientOptions) {
    const url = new URL(options.origin);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      throw new TypeError('Expected an HTTP(S) API origin');
    this.origin = url.origin;
    this.send = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.token = options.accessToken;
    this.workspace = options.tenantId;
  }

  /** The bearer token stays in memory. Pass it to a Socket.IO handshake when needed. */
  get accessToken() {
    return this.token;
  }

  get tenantId() {
    return this.workspace;
  }

  setAccessToken(token: string | undefined, tenantId?: string | null) {
    this.revision++;
    this.token = token;
    this.workspace = tenantId;
  }

  async request<K extends OperationId>(
    id: K,
    ...[input, options]: RequestArgs<K>
  ): Promise<Operations[K]['output']> {
    if (this.switching) throw new WorkspaceContextChangedError();
    const revision = this.revision;
    const current = () => {
      if (revision !== this.revision) throw new WorkspaceContextChangedError();
    };
    return this.dispatch(id, input as RequestInput | undefined, options?.signal).then(
      (data) => {
        current();
        return data;
      },
      (error: unknown) => {
        current();
        throw error;
      },
    );
  }

  async login(body: Operations['AuthController_login']['input']['body']) {
    const response = await this.request('AuthController_login', { body });
    this.setAccessToken(response.accessToken, response.activeTenant?.id ?? null);
    return response;
  }

  async register(body: Operations['AuthController_register']['input']['body']) {
    const response = await this.request('AuthController_register', { body });
    this.setAccessToken(response.accessToken, response.activeTenant?.id ?? null);
    return response;
  }

  /** Serialize refresh calls within this instance and across browser tabs when Web Locks are available. */
  refresh(): Promise<string> {
    if (this.switching) return Promise.reject(new WorkspaceContextChangedError());
    if (this.refreshFlight) return this.refreshFlight;
    const revision = this.revision;
    const execute = async () => {
      if (this.switching || revision !== this.revision) throw new WorkspaceContextChangedError();
      const response = await this.dispatch('AuthController_refresh');
      if (this.switching || revision !== this.revision) throw new WorkspaceContextChangedError();
      const changed = this.workspace !== undefined && this.workspace !== response.tenantId;
      this.workspace = response.tenantId;
      this.token = response.accessToken;
      if (changed) {
        this.revision++;
        throw new WorkspaceContextChangedError();
      }
      return response.accessToken;
    };
    const browser = globalThis as typeof globalThis & {
      navigator?: { locks?: { request<T>(name: string, callback: () => Promise<T>): Promise<T> } };
    };
    const locks = browser.navigator?.locks;
    const flight = Promise.resolve(
      locks ? locks.request(`nexora-refresh:${this.origin}`, execute) : execute(),
    ).finally(() => {
      this.refreshFlight = undefined;
    });
    this.refreshFlight = flight;
    return flight;
  }

  async switchTenant(tenantId: string) {
    if (this.switching) throw new WorkspaceContextChangedError();
    // Settle any cookie rotation first. The server changes the workspace binding of that same session.
    if (this.refreshFlight) await this.refreshFlight;
    if (this.switching) throw new WorkspaceContextChangedError();
    this.switching = true;
    const revision = ++this.revision;
    try {
      const response = await this.dispatch('AuthController_switchTenant', { body: { tenantId } });
      if (revision !== this.revision) throw new WorkspaceContextChangedError();
      this.token = response.accessToken;
      this.workspace = response.activeTenant.id;
      return response.activeTenant;
    } finally {
      this.switching = false;
    }
  }

  private async dispatch<K extends OperationId>(
    id: K,
    input?: RequestInput,
    signal?: AbortSignal,
  ): Promise<Operations[K]['output']> {
    const route = routes[id];
    const params = (input?.path ?? {}) as Record<string, unknown>;
    const path = route.path.replace(/\{([^}]+)\}/g, (_match, name: string) => {
      const value = params[name];
      if (
        (typeof value !== 'string' && typeof value !== 'number') ||
        value === '' ||
        value === '.' ||
        value === '..'
      )
        throw new TypeError(`Invalid path parameter ${name}`);
      return encodeURIComponent(String(value));
    });
    const url = new URL(path, this.origin);
    for (const [name, value] of Object.entries(input?.query ?? {})) {
      const values: unknown[] = Array.isArray(value) ? value : [value];
      for (const entry of values) {
        if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean')
          url.searchParams.append(name, String(entry));
      }
    }
    const headers = new Headers({ Accept: 'application/json' });
    for (const [key, value] of Object.entries(input?.headers ?? {}))
      if (
        typeof value === 'string' &&
        !['authorization', 'cookie', 'origin'].includes(key.toLowerCase())
      )
        headers.set(key, value);
    if (route.auth === 'bearer' && this.token) headers.set('Authorization', `Bearer ${this.token}`);
    if (input?.body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await this.send(url, {
      method: route.method,
      credentials: route.cookie ? 'include' : 'omit',
      redirect: 'error',
      body: input?.body === undefined ? undefined : JSON.stringify(input.body),
      headers,
      signal,
    });
    const requestId = response.headers.get('X-Request-Id');
    if (response.ok && response.status === 204) return undefined;
    let data: unknown;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : undefined;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new NexoraApiError(
        response.status,
        'INVALID_API_RESPONSE',
        'API response is unavailable',
        requestId,
        undefined,
      );
    }
    if (!response.ok) {
      const envelope =
        typeof data === 'object' && data ? (data as Partial<ApiErrorBody>) : undefined;
      const error = envelope?.error;
      throw new NexoraApiError(
        response.status,
        typeof error?.code === 'string' ? error.code : `HTTP_${response.status}`,
        typeof error?.message === 'string' ? error.message : 'Request failed',
        requestId ??
          (typeof envelope?.meta?.requestId === 'string' ? envelope.meta.requestId : null),
        Array.isArray(error?.validation) ? error.validation : undefined,
        error?.details,
        response.headers.get('Retry-After'),
      );
    }
    return data as Operations[K]['output'];
  }
}
