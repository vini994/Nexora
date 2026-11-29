import type { IntegrationProviderType, NormalizedIntegrationEvent } from '@nexora/contracts';

export const INTEGRATION_PROVIDER_TOKEN = Symbol('INTEGRATION_PROVIDER_TOKEN');

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresIn?: number;
  expiresAt?: string;
  scope?: string;
  idToken?: string;
}

export interface OAuthExchangeResult {
  externalAccountId: string;
  credentials: Record<string, unknown>;
  metadata: Record<string, unknown>;
}

export interface RefreshResult {
  credentials: Record<string, unknown>;
  expiresAt?: string;
}

export interface SyncResourcesResult {
  events: NormalizedIntegrationEvent[];
  nextCursor?: string;
  hasMore: boolean;
  metadataUpdates?: Record<string, unknown>;
}

export interface IntegrationProvider {
  readonly provider: IntegrationProviderType;

  getAuthorizationUrl(
    tenantId: string,
    redirectUri?: string,
  ): Promise<{ url: string; state: string }>;

  exchangeOAuthCode(
    code: string,
    redirectUri?: string,
    tenantId?: string,
  ): Promise<OAuthExchangeResult>;

  refreshCredentials(
    credentials: Record<string, unknown>,
    tenantId: string,
  ): Promise<RefreshResult>;

  verifyWebhookSignature(
    headers: Record<string, string | string[] | undefined>,
    rawBody: string | Buffer,
    secret?: string,
  ): boolean;

  normalizeWebhookEvent(
    eventType: string,
    payload: unknown,
    tenantId: string,
    integrationId: string,
  ): Promise<NormalizedIntegrationEvent[]>;

  syncResources(
    integrationId: string,
    tenantId: string,
    credentials: Record<string, unknown>,
    cursor?: string,
  ): Promise<SyncResourcesResult>;
}
