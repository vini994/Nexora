import { createHmac } from 'node:crypto';
import type { AppEnv } from '../../packages/config/src';
import { INTEGRATION_EVENT_TYPES } from '../../packages/contracts/src';
import { OAuthStateService } from '../../packages/integrations/src/oauth/oauth-state.service';
import { GitHubIntegrationProvider } from '../../packages/integrations/src/providers/github/github-integration.provider';

describe('GitHubIntegrationProvider Unit Tests', () => {
  let provider: GitHubIntegrationProvider;
  let oauthStateService: OAuthStateService;

  const webhookSecret = 'test-github-webhook-secret-32-bytes!';
  const mockEnv = {
    NODE_ENV: 'test',
    SERVICE_NAME: 'test',
    JWT_SECRET: 'test-jwt-secret-minimum-32-chars-for-testing!!',
    OAUTH_GITHUB_CLIENT_ID: 'github-client-id-123',
    OAUTH_GITHUB_CLIENT_SECRET: 'github-client-secret-456',
    OAUTH_GITHUB_WEBHOOK_SECRET: webhookSecret,
  } as unknown as AppEnv;

  const tenantId = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
  const integrationId = 'f9e8d7c6-b5a4-4321-9876-543210fedcba';

  beforeEach(() => {
    oauthStateService = new OAuthStateService(mockEnv);
    provider = new GitHubIntegrationProvider(mockEnv, oauthStateService);
  });

  describe('OAuth Flow', () => {
    it('should generate GitHub authorization URL with proper scopes and signed state', async () => {
      const { url, state } = await provider.getAuthorizationUrl(
        tenantId,
        'https://nexora.io/callback',
      );

      expect(url).toContain('https://github.com/login/oauth/authorize');
      expect(url).toContain('client_id=github-client-id-123');
      expect(url).toContain('scope=repo+read%3Auser+admin%3Arepo_hook');
      expect(url).toContain('state=');
      expect(url).toContain('redirect_uri=https%3A%2F%2Fnexora.io%2Fcallback');

      const validated = oauthStateService.validateState(state, tenantId, 'GITHUB');
      expect(validated.tenantId).toBe(tenantId);
    });

    it('should exchange code using test/mock fallback when offline', async () => {
      const result = await provider.exchangeOAuthCode('mock_oauth_code_xyz123');
      expect(result.externalAccountId).toBeDefined();
      expect(result.credentials.accessToken).toContain('gho_mock_access_token');
      expect(result.metadata.connectedVia).toBe('mock_provider');
    });
  });

  describe('Webhook Signature Verification', () => {
    it('should verify valid HMAC SHA-256 signature in X-Hub-Signature-256', () => {
      const rawBody = JSON.stringify({ action: 'opened', repository: { full_name: 'org/repo' } });
      const hmac = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
      const signatureHeader = `sha256=${hmac}`;

      const isValid = provider.verifyWebhookSignature(
        { 'x-hub-signature-256': signatureHeader },
        rawBody,
      );
      expect(isValid).toBe(true);
    });

    it('should reject invalid or tampered webhook signature', () => {
      const rawBody = JSON.stringify({ action: 'opened' });
      const signatureHeader =
        'sha256=invalidhex0123456789abcdef0123456789abcdef0123456789abcdef01234567';

      const isValid = provider.verifyWebhookSignature(
        { 'x-hub-signature-256': signatureHeader },
        rawBody,
      );
      expect(isValid).toBe(false);
    });

    it('should reject missing signature header', () => {
      const rawBody = JSON.stringify({ action: 'opened' });
      const isValid = provider.verifyWebhookSignature({}, rawBody);
      expect(isValid).toBe(false);
    });
  });

  describe('Webhook Event Normalization', () => {
    it('should normalize push event into individual commit events with sequence timestamps', async () => {
      const pushPayload = {
        ref: 'refs/heads/main',
        repository: { id: 101, name: 'nexora', full_name: 'org/nexora' },
        pusher: { name: 'dev-user' },
        commits: [
          {
            id: 'c1a2b3',
            message: 'feat: add integrations',
            timestamp: '2026-11-14T10:00:00Z',
            author: { name: 'Alice', email: 'alice@example.com' },
            url: 'https://github.com/org/nexora/commit/c1a2b3',
          },
          {
            id: 'd4e5f6',
            message: 'fix: handle webhook retries',
            timestamp: '2026-11-14T10:05:00Z',
            author: { name: 'Bob', email: 'bob@example.com' },
            url: 'https://github.com/org/nexora/commit/d4e5f6',
          },
        ],
      };

      const events = await provider.normalizeWebhookEvent(
        'push',
        pushPayload,
        tenantId,
        integrationId,
      );

      expect(events).toHaveLength(2);
      expect(events[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.GITHUB_COMMIT);
      expect(events[0]?.externalResourceId).toBe('c1a2b3');
      expect(events[0]?.sequenceOrTimestamp).toBe(new Date('2026-11-14T10:00:00Z').getTime());
      expect(events[1]?.externalResourceId).toBe('d4e5f6');
      expect(events[1]?.sequenceOrTimestamp).toBe(new Date('2026-11-14T10:05:00Z').getTime());
    });

    it('should normalize pull_request event correctly', async () => {
      const prPayload = {
        action: 'opened',
        number: 42,
        pull_request: {
          id: 5001,
          title: 'Implement Phase 9 Generic Integrations',
          body: 'Closes TASK-1234',
          state: 'open',
          merged: false,
          html_url: 'https://github.com/org/nexora/pull/42',
          user: { id: 88, login: 'lead-dev' },
          created_at: '2026-11-14T09:30:00Z',
          updated_at: '2026-11-14T09:30:00Z',
        },
        repository: { id: 101, full_name: 'org/nexora' },
      };

      const events = await provider.normalizeWebhookEvent(
        'pull_request',
        prPayload,
        tenantId,
        integrationId,
      );

      expect(events).toHaveLength(1);
      const ev = events[0]!;
      const payload = ev.payload as Record<string, unknown>;
      expect(ev.eventType).toBe(INTEGRATION_EVENT_TYPES.GITHUB_PULL_REQUEST);
      expect(ev.externalResourceId).toBe('5001');
      expect(payload.action).toBe('opened');
      expect(payload.number).toBe(42);
      expect(payload.title).toContain('Implement Phase 9');
      expect(payload.author).toBe('lead-dev');
    });

    it('should normalize pull_request_review event', async () => {
      const mockReviewInput = {
        action: 'submitted',
        review: {
          id: 991,
          state: 'approved',
          submitted_at: '2026-11-14T10:30:00Z',
          user: { id: 44, login: 'senior-reviewer' },
        },
        pull_request: { id: 5001, number: 42, title: 'Phase 9' },
        repository: { id: 101, full_name: 'org/nexora' },
      };

      const events = await provider.normalizeWebhookEvent(
        'pull_request_review',
        mockReviewInput,
        tenantId,
        integrationId,
      );

      expect(events).toHaveLength(1);
      const reviewPayload = events[0]?.payload as Record<string, unknown>;
      expect(events[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.GITHUB_REVIEW);
      expect(reviewPayload.state).toBe('approved');
      expect(reviewPayload.author).toBe('senior-reviewer');
    });

    it('should normalize issues and deployments events', async () => {
      const issueEvents = await provider.normalizeWebhookEvent(
        'issues',
        {
          action: 'opened',
          number: 10,
          issue: {
            id: 882,
            number: 10,
            title: 'Bug in webhook parsing',
            state: 'open',
            user: { login: 'qa-tester' },
          },
          repository: { full_name: 'org/nexora' },
        },
        tenantId,
        integrationId,
      );
      expect(issueEvents[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.GITHUB_ISSUE);

      const deployEvents = await provider.normalizeWebhookEvent(
        'deployment_status',
        {
          deployment: {
            id: 701,
            environment: 'production',
            ref: 'main',
            creator: { login: 'deployer' },
          },
          deployment_status: { id: 901, state: 'success', description: 'Deployment succeeded' },
          repository: { full_name: 'org/nexora' },
        },
        tenantId,
        integrationId,
      );
      const deployPayload = deployEvents[0]?.payload as Record<string, unknown>;
      expect(deployEvents[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.GITHUB_DEPLOYMENT);
      expect(deployPayload.state).toBe('success');
    });
  });

  describe('Rate Limiting & Timeouts', () => {
    it('should detect rate limit exhaustion from headers and throw error', () => {
      const headers = new Headers({
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': '1763116800',
      });

      expect(() =>
        (
          provider as unknown as { checkRateLimitHeaders: (h: Headers) => void }
        ).checkRateLimitHeaders(headers),
      ).toThrow(/rate limit exceeded/i);
    });
  });
});
