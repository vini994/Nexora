import type { AppEnv } from '../../packages/config/src';
import { INTEGRATION_EVENT_TYPES } from '../../packages/contracts/src';
import { OAuthStateService } from '../../packages/integrations/src/oauth/oauth-state.service';
import { CalendarIntegrationProvider } from '../../packages/integrations/src/providers/calendar/calendar-integration.provider';

describe('CalendarIntegrationProvider Unit Tests', () => {
  let provider: CalendarIntegrationProvider;
  let oauthStateService: OAuthStateService;

  const webhookSecret = 'test-google-channel-token-secret-32b!';
  const mockEnv = {
    NODE_ENV: 'test',
    SERVICE_NAME: 'test',
    JWT_SECRET: 'test-jwt-secret-minimum-32-chars-for-testing!!',
    OAUTH_GOOGLE_CLIENT_ID: 'google-client-id-123',
    OAUTH_GOOGLE_CLIENT_SECRET: 'google-client-secret-456',
    OAUTH_GOOGLE_WEBHOOK_SECRET: webhookSecret,
  } as unknown as AppEnv;

  const tenantId = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
  const integrationId = 'f9e8d7c6-b5a4-4321-9876-543210fedcba';

  beforeEach(() => {
    oauthStateService = new OAuthStateService(mockEnv);
    provider = new CalendarIntegrationProvider(mockEnv, oauthStateService);
  });

  describe('OAuth Authorization & Token Refresh', () => {
    it('should generate Google authorization URL requesting offline access (refresh token)', async () => {
      const { url, state } = await provider.getAuthorizationUrl(
        tenantId,
        'https://nexora.io/oauth/google',
      );

      expect(url).toContain('https://accounts.google.com/o/oauth2/v2/auth');
      expect(url).toContain('access_type=offline');
      expect(url).toContain('prompt=consent');
      expect(url).toContain('client_id=google-client-id-123');

      const validated = oauthStateService.validateState(state, tenantId, 'GOOGLE_CALENDAR');
      expect(validated.provider).toBe('GOOGLE_CALENDAR');
    });

    it('should exchange code and return encrypted access & refresh token structures', async () => {
      const result = await provider.exchangeOAuthCode('mock_google_code_123');

      expect(result.externalAccountId).toBeDefined();
      expect(result.credentials.accessToken).toContain('ya29.mock_access_token');
      expect(result.credentials.refreshToken).toContain('mock_refresh_token');
      expect(result.credentials.expiresAt).toBeDefined();
    });

    it('should refresh expired credentials and provide new expiry date', async () => {
      const oldCredentials = {
        accessToken: 'ya29.old_expired_token',
        refreshToken: '1//mock_refresh_token_xyz',
        expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      };

      const refreshed = await provider.refreshCredentials(oldCredentials, tenantId);

      expect(refreshed.credentials.accessToken).toBeDefined();
      expect(refreshed.credentials.accessToken).not.toBe(oldCredentials.accessToken);
      expect(refreshed.expiresAt).toBeDefined();
      expect(new Date(refreshed.expiresAt!).getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe('Webhook & Push Notifications', () => {
    it('should verify legitimate Google X-Goog-Channel-Token header', () => {
      const isValid = provider.verifyWebhookSignature(
        { 'x-goog-channel-token': webhookSecret },
        '',
      );
      expect(isValid).toBe(true);
    });

    it('should reject invalid or missing Google channel token', () => {
      expect(provider.verifyWebhookSignature({ 'x-goog-channel-token': 'wrong-token' }, '')).toBe(
        false,
      );
      expect(provider.verifyWebhookSignature({}, '')).toBe(false);
    });

    it('should normalize Google push notification event', async () => {
      const notification = {
        channelId: 'channel-uuid-1234',
        resourceState: 'exists',
        resourceId: 'res-id-99',
      };

      const events = await provider.normalizeWebhookEvent(
        'sync',
        notification,
        tenantId,
        integrationId,
      );

      expect(events).toHaveLength(1);
      const evPayload = events[0]?.payload as Record<string, unknown>;
      expect(events[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.CALENDAR_SYNC_COMPLETED);
      expect(evPayload.syncRequired).toBe(true);
    });
  });

  describe('Incremental Synchronization & Cursors', () => {
    it('should execute incremental synchronization and advance sync cursor', async () => {
      const credentials = {
        accessToken: 'mock_token',
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      };

      const result = await provider.syncResources(
        integrationId,
        tenantId,
        credentials,
        'cursor_token_1',
      );

      expect(result.events.length).toBeGreaterThan(0);
      expect(result.nextCursor).toBeDefined();
      expect(result.events[0]?.eventType).toBe(INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED);
      const syncPayload = result.events[0]?.payload as Record<string, unknown>;
      expect(syncPayload.title).toBeDefined();
      expect(syncPayload.startTime).toBeDefined();
      expect(syncPayload.endTime).toBeDefined();
    });

    it('should proactively refresh token before sync if token is near expiration', async () => {
      const spyRefresh = jest.spyOn(provider, 'refreshCredentials');

      const expiringCredentials = {
        accessToken: 'mock_expiring_token',
        refreshToken: 'mock_refresh',
        expiresAt: new Date(Date.now() + 30 * 1000).toISOString(), // expires in 30 seconds
      };

      await provider.syncResources(integrationId, tenantId, expiringCredentials);

      expect(spyRefresh).toHaveBeenCalled();
    });
  });
});
