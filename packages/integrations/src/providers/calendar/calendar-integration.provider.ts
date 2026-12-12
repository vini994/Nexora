import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import {
  INTEGRATION_EVENT_TYPES,
  type CalendarEventDto,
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

@Injectable()
export class CalendarIntegrationProvider implements IntegrationProvider {
  readonly provider: IntegrationProviderType = 'GOOGLE_CALENDAR';
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-integrations-calendar',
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
      (!this.env.OAUTH_GOOGLE_CLIENT_ID || !this.env.OAUTH_GOOGLE_CLIENT_SECRET)
    ) {
      throw new ServiceUnavailableException('OAuth provider credentials are not configured');
    }
    const { state } = this.oauthStateService.generateState(tenantId, this.provider, redirectUri);
    const clientId = this.env.OAUTH_GOOGLE_CLIENT_ID || 'nexora-google-client-id';
    const scopes = [
      'https://www.googleapis.com/auth/calendar.readonly',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' ');

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      scope: scopes,
      access_type: 'offline', // Demands refresh_token
      prompt: 'consent',
      state,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    });

    const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    return { url, state };
  }

  async exchangeOAuthCode(
    code: string,
    redirectUri?: string,
    _tenantId?: string,
  ): Promise<OAuthExchangeResult> {
    const clientId = this.env.OAUTH_GOOGLE_CLIENT_ID;
    const clientSecret = this.env.OAUTH_GOOGLE_CLIENT_SECRET;

    // Test / mock flow
    if (
      this.localFixtures &&
      (!clientId || !clientSecret || code.startsWith('mock_') || code.startsWith('test_'))
    ) {
      const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
      return {
        externalAccountId: `google_user_${code.slice(0, 10)}`,
        credentials: {
          accessToken: `ya29.mock_access_token_${code}`,
          refreshToken: `1//mock_refresh_token_${code}`,
          tokenType: 'Bearer',
          expiresAt,
          createdAt: new Date().toISOString(),
        },
        metadata: {
          email: `calendar-user-${code.slice(0, 6)}@example.com`,
          primaryCalendarId: 'primary',
          connectedVia: 'mock_provider',
        },
      };
    }

    if (!clientId || !clientSecret)
      throw new ServiceUnavailableException('OAuth provider credentials are not configured');

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const response = await fetch('https://oauth2.googleapis.com/token', {
        redirect: 'error',
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          ...(redirectUri ? { redirect_uri: redirectUri } : {}),
        }).toString(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`Google OAuth token exchange failed with status ${response.status}`);
      }

      const data = (await response.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
        token_type: string;
        id_token?: string;
      };

      const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString();

      // Retrieve user info
      let externalAccountId = `google_${Date.now()}`;
      let userEmail = 'calendar-user@gmail.com';

      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${data.access_token}` },
      });

      if (userRes.ok) {
        const userInfo = (await userRes.json()) as { id: string; email: string };
        externalAccountId = userInfo.id;
        userEmail = userInfo.email;
      }

      return {
        externalAccountId,
        credentials: {
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          tokenType: data.token_type ?? 'Bearer',
          expiresAt,
          createdAt: new Date().toISOString(),
        },
        metadata: {
          email: userEmail,
          primaryCalendarId: 'primary',
          connectedVia: 'oauth',
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Google Calendar OAuth exchange error: ${message}`);
      throw err;
    }
  }

  async refreshCredentials(
    credentials: Record<string, unknown>,
    _tenantId: string,
  ): Promise<RefreshResult> {
    const refreshToken = credentials.refreshToken as string | undefined;
    if (!refreshToken) {
      throw new Error('Cannot refresh Google Calendar credentials: no refresh_token present');
    }

    const clientId = this.env.OAUTH_GOOGLE_CLIENT_ID;
    const clientSecret = this.env.OAUTH_GOOGLE_CLIENT_SECRET;

    // Mock refresh
    if (
      this.localFixtures &&
      (!clientId || !clientSecret || refreshToken.includes('mock') || refreshToken.includes('test'))
    ) {
      const newExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
      return {
        credentials: {
          ...credentials,
          accessToken: `ya29.refreshed_mock_token_${Date.now()}`,
          expiresAt: newExpiresAt,
          refreshedAt: new Date().toISOString(),
        },
        expiresAt: newExpiresAt,
      };
    }

    if (!clientId || !clientSecret)
      throw new ServiceUnavailableException('OAuth provider credentials are not configured');
    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
      });

      if (!response.ok) {
        throw new Error(`Google Calendar refresh token failed with status ${response.status}`);
      }

      const data = (await response.json()) as {
        access_token: string;
        expires_in: number;
        token_type: string;
      };

      const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString();

      return {
        credentials: {
          ...credentials,
          accessToken: data.access_token,
          tokenType: data.token_type ?? 'Bearer',
          expiresAt,
          refreshedAt: new Date().toISOString(),
        },
        expiresAt,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Google Calendar refresh error: ${message}`);
      throw err;
    }
  }

  verifyWebhookSignature(
    headers: Record<string, string | string[] | undefined>,
    _rawBody: string | Buffer,
    secretOverride?: string,
  ): boolean {
    // Google push notifications deliver channel token header X-Goog-Channel-Token
    const channelToken = headers['x-goog-channel-token'] ?? headers['X-Goog-Channel-Token'];

    if (!channelToken || typeof channelToken !== 'string') {
      return false;
    }

    const secret = secretOverride || this.env.OAUTH_GOOGLE_WEBHOOK_SECRET;
    if (!secret) return false;

    const tokenBuf = Buffer.from(channelToken, 'utf8');
    const secretBuf = Buffer.from(secret, 'utf8');

    if (tokenBuf.length !== secretBuf.length) {
      return false;
    }

    return timingSafeEqual(tokenBuf, secretBuf);
  }

  async normalizeWebhookEvent(
    eventType: string,
    payload: unknown,
    tenantId: string,
    integrationId: string,
  ): Promise<NormalizedIntegrationEvent[]> {
    const raw = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const resourceState =
      typeof raw.resourceState === 'string' ? raw.resourceState : eventType || 'sync';
    const channelId =
      typeof raw.channelId === 'string'
        ? raw.channelId
        : typeof raw.id === 'string'
          ? raw.id
          : `cal_ch_${Date.now()}`;
    const resourceId = typeof raw.resourceId === 'string' ? raw.resourceId : undefined;
    const now = new Date().toISOString();

    return [
      {
        eventType: INTEGRATION_EVENT_TYPES.CALENDAR_SYNC_COMPLETED,
        provider: 'GOOGLE_CALENDAR',
        integrationId,
        tenantId,
        externalResourceId: String(channelId),
        sequenceOrTimestamp: Date.now(),
        occurredAt: now,
        payload: {
          resourceState,
          channelId,
          resourceId,
          syncRequired: resourceState === 'exists' || resourceState === 'sync',
        },
      },
    ];
  }

  async syncResources(
    integrationId: string,
    tenantId: string,
    credentials: Record<string, unknown>,
    cursor?: string,
  ): Promise<SyncResourcesResult> {
    let accessToken = credentials.accessToken as string | undefined;
    const expiresAt = credentials.expiresAt as string | undefined;

    // Check expiration and proactively refresh
    if (expiresAt && new Date(expiresAt).getTime() <= Date.now() + 60_000) {
      this.logger.log(`Access token expired or near expiry, proactively refreshing`);
      const refreshed = await this.refreshCredentials(credentials, tenantId);
      credentials = refreshed.credentials;
      accessToken = refreshed.credentials.accessToken as string;
    }

    if (!accessToken) {
      throw new Error('Calendar sync failed: missing access token in credentials');
    }

    const now = new Date().toISOString();

    // Mock / test data generation
    if (this.localFixtures && (accessToken.includes('mock') || accessToken.includes('test'))) {
      const mockEventId = `cal_event_${cursor ?? 'init'}_${Date.now()}`;
      const nextSyncToken = `sync_token_${Date.now()}`;

      const calendarEvent: CalendarEventDto = {
        tenantId,
        integrationId,
        externalId: mockEventId,
        title: 'Project Sync & Architecture Review',
        description: 'Bi-weekly architectural sync discussing Phase 9 Integrations.',
        location: 'Google Meet',
        startTime: new Date(Date.now() + 3600 * 1000).toISOString(),
        endTime: new Date(Date.now() + 7200 * 1000).toISOString(),
        status: 'confirmed',
        attendees: [
          { email: 'alex@example.com', name: 'Alex Lead', responseStatus: 'accepted' },
          { email: 'sarah@example.com', name: 'Sarah Engineer', responseStatus: 'tentative' },
        ],
        metadata: { htmlLink: 'https://calendar.google.com/event?eid=mock123' },
      };

      const normalized: NormalizedIntegrationEvent = {
        eventType: INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED,
        provider: 'GOOGLE_CALENDAR',
        integrationId,
        tenantId,
        externalResourceId: mockEventId,
        sequenceOrTimestamp: Date.now(),
        occurredAt: now,
        payload: calendarEvent,
      };

      return {
        events: [normalized],
        nextCursor: nextSyncToken,
        hasMore: false,
        metadataUpdates: {
          syncToken: nextSyncToken,
          lastSyncedAt: now,
        },
      };
    }

    try {
      const calendarId = 'primary';
      const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`);
      url.searchParams.set('maxResults', '100');
      url.searchParams.set('singleEvents', 'true');

      if (cursor) {
        url.searchParams.set('syncToken', cursor);
      } else {
        url.searchParams.set('timeMin', new Date(Date.now() - 30 * 86400 * 1000).toISOString());
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(url.toString(), {
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Handle 410 Gone: syncToken invalidated -> full sync required
      if (response.status === 410) {
        this.logger.warn(
          `Google Calendar syncToken expired (HTTP 410 Gone); performing full resync`,
        );
        return this.syncResources(integrationId, tenantId, credentials, undefined);
      }

      // Handle 403 / 429 Rate Limits
      if (response.status === 403 || response.status === 429) {
        throw new Error(`Google Calendar API rate limit exceeded: HTTP ${response.status}`);
      }

      if (!response.ok) {
        throw new Error(`Google Calendar events list failed with status ${response.status}`);
      }

      const data = (await response.json()) as {
        items?: Array<{
          id: string;
          summary?: string;
          description?: string;
          location?: string;
          status?: string;
          start?: { dateTime?: string; date?: string };
          end?: { dateTime?: string; date?: string };
          attendees?: Array<{ email: string; displayName?: string; responseStatus?: string }>;
          updated?: string;
        }>;
        nextPageToken?: string;
        nextSyncToken?: string;
      };

      const items = data.items ?? [];
      const events: NormalizedIntegrationEvent[] = items.map((item) => {
        const startTime = item.start?.dateTime ?? item.start?.date ?? now;
        const endTime = item.end?.dateTime ?? item.end?.date ?? now;
        const occurredAt = item.updated ?? now;

        const calDto: CalendarEventDto = {
          tenantId,
          integrationId,
          externalId: item.id,
          title: item.summary || 'Untitled Event',
          description: item.description,
          location: item.location,
          startTime,
          endTime,
          status: item.status || 'confirmed',
          attendees: (item.attendees ?? []).map((a) => ({
            email: a.email,
            name: a.displayName,
            responseStatus: a.responseStatus,
          })),
          metadata: {},
        };

        return {
          eventType:
            item.status === 'cancelled'
              ? INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_DELETED
              : INTEGRATION_EVENT_TYPES.CALENDAR_EVENT_UPSERTED,
          provider: 'GOOGLE_CALENDAR',
          integrationId,
          tenantId,
          externalResourceId: item.id,
          sequenceOrTimestamp: new Date(occurredAt).getTime(),
          occurredAt,
          payload: calDto,
        };
      });

      const nextCursor = data.nextPageToken ?? data.nextSyncToken;
      const hasMore = Boolean(data.nextPageToken);

      return {
        events,
        nextCursor,
        hasMore,
        metadataUpdates: {
          syncToken: data.nextSyncToken ?? cursor,
          lastSyncedAt: now,
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Calendar sync error: ${message}`);
      throw err;
    }
  }
}
