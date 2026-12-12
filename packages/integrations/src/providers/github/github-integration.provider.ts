import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import {
  INTEGRATION_EVENT_TYPES,
  type IntegrationProviderType,
  type NormalizedIntegrationEvent,
} from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import type {
  IntegrationProvider,
  OAuthExchangeResult,
  RefreshResult,
  SyncResourcesResult,
} from '../../interfaces/integration-provider.interface';
import { OAuthStateService } from '../../oauth/oauth-state.service';

interface GitHubWebhookPayload {
  action?: string;
  ref?: string;
  number?: number;
  repository?: {
    id?: number | string;
    full_name?: string;
    owner?: { id?: number | string; login?: string };
  };
  sender?: { login?: string };
  commits?: Array<{
    id?: string;
    sha?: string;
    message?: string;
    timestamp?: string;
    url?: string;
    author?: { name?: string; email?: string };
  }>;
  pull_request?: {
    id?: number;
    number?: number;
    title?: string;
    body?: string;
    state?: string;
    merged?: boolean;
    created_at?: string;
    updated_at?: string;
    html_url?: string;
    user?: { id?: number; login?: string };
  };
  review?: {
    id?: number;
    state?: string;
    submitted_at?: string;
    user?: { id?: number; login?: string };
  };
  issue?: {
    id?: number;
    number?: number;
    title?: string;
    body?: string;
    state?: string;
    created_at?: string;
    updated_at?: string;
    html_url?: string;
    user?: { id?: number; login?: string };
  };
  deployment?: {
    id?: number;
    environment?: string;
    created_at?: string;
    ref?: string;
    creator?: { login?: string };
  };
  deployment_status?: {
    id?: number;
    state?: string;
    description?: string;
    created_at?: string;
  };
}

@Injectable()
export class GitHubIntegrationProvider implements IntegrationProvider {
  readonly provider: IntegrationProviderType = 'GITHUB';
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-integrations-github',
    level: 'info',
  });

  private get localFixtures(): boolean {
    return this.env.NODE_ENV === 'test';
  }

  constructor(
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    private readonly oauthStateService: OAuthStateService,
  ) {}

  async getAuthorizationUrl(
    tenantId: string,
    redirectUri?: string,
  ): Promise<{ url: string; state: string }> {
    if (
      !this.localFixtures &&
      (!this.env.OAUTH_GITHUB_CLIENT_ID || !this.env.OAUTH_GITHUB_CLIENT_SECRET)
    ) {
      throw new ServiceUnavailableException('OAuth provider credentials are not configured');
    }
    const { state } = this.oauthStateService.generateState(tenantId, this.provider, redirectUri);
    const clientId = this.env.OAUTH_GITHUB_CLIENT_ID || 'nexora-github-client-id';
    const scopes = ['repo', 'read:user', 'admin:repo_hook'].join(' ');

    const params = new URLSearchParams({
      client_id: clientId,
      scope: scopes,
      state,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    });

    const url = `https://github.com/login/oauth/authorize?${params.toString()}`;
    return { url, state };
  }

  async exchangeOAuthCode(
    code: string,
    redirectUri?: string,
    _tenantId?: string,
  ): Promise<OAuthExchangeResult> {
    const clientId = this.env.OAUTH_GITHUB_CLIENT_ID;
    const clientSecret = this.env.OAUTH_GITHUB_CLIENT_SECRET;

    // Deterministic fallback for test / offline development
    if (
      this.localFixtures &&
      (!clientId || !clientSecret || code.startsWith('mock_') || code.startsWith('test_'))
    ) {
      return {
        externalAccountId: `gh_user_${code.slice(0, 12)}`,
        credentials: {
          accessToken: `gho_mock_access_token_${code}`,
          tokenType: 'bearer',
          scope: 'repo,read:user,admin:repo_hook',
          createdAt: new Date().toISOString(),
        },
        metadata: {
          accountLogin: `octocat-${code.slice(0, 8)}`,
          accountType: 'User',
          connectedVia: 'mock_provider',
        },
      };
    }

    if (!clientId || !clientSecret)
      throw new ServiceUnavailableException('OAuth provider credentials are not configured');

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const response = await fetch('https://github.com/login/oauth/access_token', {
        redirect: 'error',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'Nexora-Integration-Worker/1.0',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      this.checkRateLimitHeaders(response.headers);

      if (!response.ok) {
        throw new Error(`GitHub OAuth token exchange failed with status ${response.status}`);
      }

      const data = (await response.json()) as {
        access_token?: string;
        token_type?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (data.error || !data.access_token) {
        throw new Error(
          `GitHub OAuth error: ${data.error_description || data.error || 'Missing access token'}`,
        );
      }

      // Fetch user profile to identify external account
      const userResponse = await fetch('https://api.github.com/user', {
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: `Bearer ${data.access_token}`,
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'Nexora-Integration-Worker/1.0',
        },
      });

      let externalAccountId = `gh_${Date.now()}`;
      let accountLogin = 'github-user';

      if (userResponse.ok) {
        const userData = (await userResponse.json()) as { id: number; login: string };
        externalAccountId = String(userData.id);
        accountLogin = userData.login;
      }

      return {
        externalAccountId,
        credentials: {
          accessToken: data.access_token,
          tokenType: data.token_type ?? 'bearer',
          scope: data.scope,
          createdAt: new Date().toISOString(),
        },
        metadata: {
          accountLogin,
          connectedVia: 'oauth',
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`GitHub OAuth exchange error: ${message}`);
      throw err;
    }
  }

  async refreshCredentials(
    credentials: Record<string, unknown>,
    _tenantId: string,
  ): Promise<RefreshResult> {
    // GitHub apps with expiring tokens support refresh, classic personal/OAuth tokens don't expire
    return {
      credentials,
      expiresAt: credentials.expiresAt as string | undefined,
    };
  }

  verifyWebhookSignature(
    headers: Record<string, string | string[] | undefined>,
    rawBody: string | Buffer,
    secretOverride?: string,
  ): boolean {
    const signatureHeader = headers['x-hub-signature-256'] ?? headers['X-Hub-Signature-256'];

    if (!signatureHeader || typeof signatureHeader !== 'string') {
      return false;
    }

    const secret = secretOverride || this.env.OAUTH_GITHUB_WEBHOOK_SECRET;
    if (!secret) return false;

    const hmac = createHmac('sha256', secret);
    const bodyBuffer = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
    const computedSignature = `sha256=${hmac.update(bodyBuffer).digest('hex')}`;

    const sigBuf = Buffer.from(signatureHeader, 'utf8');
    const compBuf = Buffer.from(computedSignature, 'utf8');

    if (sigBuf.length !== compBuf.length) {
      return false;
    }

    return timingSafeEqual(sigBuf, compBuf);
  }

  async normalizeWebhookEvent(
    eventType: string,
    payload: unknown,
    tenantId: string,
    integrationId: string,
  ): Promise<NormalizedIntegrationEvent[]> {
    const raw = (payload && typeof payload === 'object' ? payload : {}) as GitHubWebhookPayload;
    const normalizedEvents: NormalizedIntegrationEvent[] = [];
    const now = new Date().toISOString();

    switch (eventType) {
      case 'push': {
        const repoName = raw.repository?.full_name ?? 'unknown-repo';
        const commits = Array.isArray(raw.commits) ? raw.commits : [];

        for (const commit of commits) {
          const commitTimestamp = commit.timestamp
            ? new Date(commit.timestamp).getTime()
            : Date.now();
          normalizedEvents.push({
            eventType: INTEGRATION_EVENT_TYPES.GITHUB_COMMIT,
            provider: 'GITHUB',
            integrationId,
            tenantId,
            externalResourceId: String(commit.id ?? commit.sha),
            sequenceOrTimestamp: commitTimestamp,
            occurredAt: commit.timestamp ?? now,
            payload: {
              repository: repoName,
              ref: raw.ref,
              commitId: commit.id ?? commit.sha,
              message: commit.message,
              author: commit.author?.name,
              authorEmail: commit.author?.email,
              url: commit.url,
            },
          });
        }
        break;
      }

      case 'pull_request': {
        const pr = raw.pull_request ?? {};
        const occurredAt = pr.updated_at ?? pr.created_at ?? now;
        normalizedEvents.push({
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_PULL_REQUEST,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: String(pr.id ?? raw.number),
          sequenceOrTimestamp: new Date(occurredAt).getTime(),
          occurredAt,
          payload: {
            action: raw.action,
            number: raw.number ?? pr.number,
            title: pr.title,
            body: pr.body,
            state: pr.state,
            merged: Boolean(pr.merged),
            author: pr.user?.login,
            htmlUrl: pr.html_url,
            repository: raw.repository?.full_name,
          },
        });
        break;
      }

      case 'pull_request_review': {
        const review = raw.review ?? {};
        const pr = raw.pull_request ?? {};
        const occurredAt = review.submitted_at ?? now;
        normalizedEvents.push({
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_REVIEW,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: String(review.id),
          sequenceOrTimestamp: new Date(occurredAt).getTime(),
          occurredAt,
          payload: {
            action: raw.action,
            reviewId: String(review.id),
            state: review.state,
            author: review.user?.login,
            pullRequestNumber: pr.number,
            pullRequestTitle: pr.title,
            repository: raw.repository?.full_name,
          },
        });
        break;
      }

      case 'issues': {
        const issue = raw.issue ?? {};
        const occurredAt = issue.updated_at ?? issue.created_at ?? now;
        normalizedEvents.push({
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_ISSUE,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: String(issue.id ?? issue.number),
          sequenceOrTimestamp: new Date(occurredAt).getTime(),
          occurredAt,
          payload: {
            action: raw.action,
            number: issue.number,
            title: issue.title,
            body: issue.body,
            state: issue.state,
            author: issue.user?.login,
            htmlUrl: issue.html_url,
            repository: raw.repository?.full_name,
          },
        });
        break;
      }

      case 'deployment':
      case 'deployment_status': {
        const deployment = raw.deployment ?? {};
        const status = raw.deployment_status ?? {};
        const occurredAt = status.created_at ?? deployment.created_at ?? now;
        normalizedEvents.push({
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_DEPLOYMENT,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: String(deployment.id ?? status.id),
          sequenceOrTimestamp: new Date(occurredAt).getTime(),
          occurredAt,
          payload: {
            deploymentId: String(deployment.id),
            environment: deployment.environment,
            state: status.state ?? 'created',
            description: status.description,
            creator: deployment.creator?.login,
            repository: raw.repository?.full_name,
            ref: deployment.ref,
          },
        });
        break;
      }

      default: {
        // Generic repository/lifecycle event
        normalizedEvents.push({
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_REPOSITORY,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: String(raw.repository?.id ?? raw.action ?? eventType),
          sequenceOrTimestamp: Date.now(),
          occurredAt: now,
          payload: {
            action: raw.action ?? eventType,
            repository: raw.repository?.full_name,
            sender: raw.sender?.login,
          },
        });
        break;
      }
    }

    return normalizedEvents;
  }

  async syncResources(
    integrationId: string,
    tenantId: string,
    credentials: Record<string, unknown>,
    cursor?: string,
  ): Promise<SyncResourcesResult> {
    const token = credentials.accessToken as string | undefined;
    if (!token) {
      throw new Error('GitHub sync failed: missing access token in credentials');
    }

    // Incremental sync cursor: page or timestamp
    const page = cursor ? parseInt(cursor, 10) : 1;
    const now = new Date().toISOString();

    // If offline / test token
    if (this.localFixtures && (token.includes('mock') || token.includes('test'))) {
      const mockEvents: NormalizedIntegrationEvent[] = [
        {
          eventType: INTEGRATION_EVENT_TYPES.GITHUB_REPOSITORY,
          provider: 'GITHUB',
          integrationId,
          tenantId,
          externalResourceId: `mock_repo_${page}`,
          sequenceOrTimestamp: Date.now(),
          occurredAt: now,
          payload: {
            repository: `octocat/hello-world-${page}`,
            description: 'Mock repository from sync',
            isPrivate: false,
          },
        },
      ];
      return {
        events: mockEvents,
        nextCursor: page < 3 ? String(page + 1) : undefined,
        hasMore: page < 3,
        metadataUpdates: { lastSyncedAt: now, syncedPages: page },
      };
    }

    try {
      const response = await fetch(`https://api.github.com/user/repos?per_page=30&page=${page}`, {
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'Nexora-Integration-Worker/1.0',
        },
      });

      this.checkRateLimitHeaders(response.headers);

      if (!response.ok) {
        throw new Error(`GitHub repositories sync failed with status ${response.status}`);
      }

      const repos = (await response.json()) as Array<{
        id: number;
        full_name: string;
        private: boolean;
        updated_at: string;
      }>;

      const events: NormalizedIntegrationEvent[] = repos.map((repo) => ({
        eventType: INTEGRATION_EVENT_TYPES.GITHUB_REPOSITORY,
        provider: 'GITHUB',
        integrationId,
        tenantId,
        externalResourceId: String(repo.id),
        sequenceOrTimestamp: new Date(repo.updated_at).getTime(),
        occurredAt: repo.updated_at,
        payload: {
          repository: repo.full_name,
          isPrivate: repo.private,
        },
      }));

      const hasMore = repos.length === 30;
      return {
        events,
        nextCursor: hasMore ? String(page + 1) : undefined,
        hasMore,
        metadataUpdates: { lastSyncedAt: now, currentCursor: page },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`GitHub sync error: ${message}`);
      throw err;
    }
  }

  private checkRateLimitHeaders(headers: Headers): void {
    const remaining = headers.get('x-ratelimit-remaining');
    const reset = headers.get('x-ratelimit-reset');

    if (remaining !== null && parseInt(remaining, 10) <= 0) {
      const resetTime = reset ? new Date(parseInt(reset, 10) * 1000).toISOString() : 'soon';
      throw new Error(`GitHub API rate limit exceeded. Reset at ${resetTime}`);
    }
  }
}
