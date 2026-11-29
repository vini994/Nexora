import { Inject, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { IntegrationProviderType, OAuthStatePayload } from '@nexora/contracts';
import { OAuthStatePayloadSchema } from '@nexora/contracts';

export interface GeneratedOAuthState {
  state: string;
  nonce: string;
}

@Injectable()
export class OAuthStateService {
  private readonly stateSecret: Buffer;
  private readonly STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {
    const rawSecret =
      this.env.JWT_SECRET ||
      this.env.INTEGRATION_ENCRYPTION_KEY ||
      'nexora-dev-oauth-state-signing-secret!';
    this.stateSecret = Buffer.from(rawSecret, 'utf8');
  }

  /**
   * Generates a signed, tamper-proof state token for OAuth authorization flows.
   */
  generateState(
    tenantId: string,
    provider: IntegrationProviderType,
    redirectUri?: string,
  ): GeneratedOAuthState {
    const nonce = randomBytes(16).toString('hex');
    const timestamp = Date.now();

    const payload: OAuthStatePayload = {
      tenantId,
      provider,
      nonce,
      timestamp,
      ...(redirectUri ? { redirectUri } : {}),
    };

    const payloadJson = JSON.stringify(payload);
    const payloadBase64 = Buffer.from(payloadJson, 'utf8').toString('base64url');
    const signature = this.computeSignature(payloadBase64);

    const state = `${payloadBase64}.${signature}`;
    return { state, nonce };
  }

  /**
   * Validates state signature, expiration, and tenant ownership.
   */
  validateState(
    rawState: string,
    expectedTenantId: string,
    expectedProvider: IntegrationProviderType,
  ): OAuthStatePayload {
    if (!rawState || typeof rawState !== 'string') {
      throw new Error('OAuth state is missing or empty');
    }

    const parts = rawState.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error('Malformed OAuth state format');
    }

    const payloadBase64 = parts[0];
    const signature = parts[1];
    const expectedSignature = this.computeSignature(payloadBase64);

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSignature, 'utf8');

    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new Error('Invalid OAuth state signature: state was forged or tampered with');
    }

    let parsedPayload: unknown;
    try {
      const json = Buffer.from(payloadBase64, 'base64url').toString('utf8');
      parsedPayload = JSON.parse(json);
    } catch {
      throw new Error('Invalid OAuth state payload encoding');
    }

    const parseResult = OAuthStatePayloadSchema.safeParse(parsedPayload);
    if (!parseResult.success) {
      throw new Error(
        `OAuth state payload schema validation failed: ${parseResult.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ')}`,
      );
    }

    const statePayload = parseResult.data;

    // Check expiration
    const now = Date.now();
    if (now - statePayload.timestamp > this.STATE_TTL_MS) {
      throw new Error('OAuth state has expired');
    }

    // Check clock skew (future timestamp)
    if (statePayload.timestamp > now + 30_000) {
      throw new Error('OAuth state timestamp is invalid (in the future)');
    }

    // Check tenant isolation
    if (statePayload.tenantId !== expectedTenantId) {
      throw new Error('OAuth state tenant mismatch: cross-tenant authorization rejected');
    }

    // Check provider match
    if (statePayload.provider !== expectedProvider) {
      throw new Error(
        `OAuth state provider mismatch: expected ${expectedProvider}, got ${statePayload.provider}`,
      );
    }

    return statePayload;
  }

  private computeSignature(data: string): string {
    return createHmac('sha256', this.stateSecret).update(data).digest('base64url');
  }
}
