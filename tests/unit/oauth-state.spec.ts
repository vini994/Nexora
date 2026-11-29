import type { AppEnv } from '../../packages/config/src';
import { OAuthStateService } from '../../packages/integrations/src/oauth/oauth-state.service';

describe('OAuthStateService Unit Tests', () => {
  let service: OAuthStateService;
  const mockEnv = {
    NODE_ENV: 'test',
    SERVICE_NAME: 'test',
    JWT_SECRET: 'test-jwt-secret-minimum-32-chars-for-testing!!',
  } as unknown as AppEnv;

  const tenantId = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
  const _otherTenantId = 'f9e8d7c6-b5a4-4321-9876-543210fedcba';

  beforeEach(() => {
    service = new OAuthStateService(mockEnv);
  });

  it('should generate and successfully validate a legitimate OAuth state token', () => {
    const { state, nonce } = service.generateState(
      tenantId,
      'GITHUB',
      'https://app.nexora.io/callback',
    );

    expect(state).toBeDefined();
    expect(state).toContain('.');
    expect(nonce).toBeDefined();

    const validated = service.validateState(state, tenantId, 'GITHUB');
    expect(validated.tenantId).toBe(tenantId);
    expect(validated.provider).toBe('GITHUB');
    expect(validated.nonce).toBe(nonce);
    expect(validated.redirectUri).toBe('https://app.nexora.io/callback');
  });

  it('should reject state token when signature is forged or tampered with', () => {
    const { state } = service.generateState(tenantId, 'GITHUB');
    const [payload, sig] = state.split('.');
    const tamperedSig = (sig ?? 'signature').slice(0, -4) + 'abcd';
    const tamperedState = `${payload}.${tamperedSig}`;

    expect(() => service.validateState(tamperedState, tenantId, 'GITHUB')).toThrow(
      /invalid oauth state signature/i,
    );
  });

  it('should reject expired state tokens', () => {
    // Generate state with a timestamp older than 10 minutes
    const oldTimestamp = Date.now() - 15 * 60 * 1000;
    const payload = {
      tenantId,
      provider: 'GITHUB',
      nonce: '1234567890123456',
      timestamp: oldTimestamp,
    };
    const payloadBase64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    // Access private computeSignature for test
    const signature = (
      service as unknown as { computeSignature: (p: string) => string }
    ).computeSignature(payloadBase64);
    const expiredState = `${payloadBase64}.${signature}`;

    expect(() => service.validateState(expiredState, tenantId, 'GITHUB')).toThrow(
      /oauth state has expired/i,
    );
  });

  it('should reject state tokens dated in the future beyond clock-skew tolerance', () => {
    const futureTimestamp = Date.now() + 60 * 1000; // 60 seconds into future
    const payload = {
      tenantId,
      provider: 'GITHUB',
      nonce: '1234567890123456',
      timestamp: futureTimestamp,
    };
    const payloadBase64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = (
      service as unknown as { computeSignature: (p: string) => string }
    ).computeSignature(payloadBase64);
    const futureState = `${payloadBase64}.${signature}`;

    expect(() => service.validateState(futureState, tenantId, 'GITHUB')).toThrow(
      /timestamp is invalid/i,
    );
  });

  it('should reject state when expected tenant does not match generated tenant (cross-tenant attack)', () => {
    const tenantA = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
    const tenantB = 'f9e8d7c6-b5a4-4321-9876-543210fedcba';

    const { state } = service.generateState(tenantA, 'GITHUB');

    expect(() => service.validateState(state, tenantB, 'GITHUB')).toThrow(/tenant mismatch/i);
  });

  it('should reject state when expected provider does not match generated provider', () => {
    const { state } = service.generateState(tenantId, 'GITHUB');

    expect(() => service.validateState(state, tenantId, 'GOOGLE_CALENDAR')).toThrow(
      /provider mismatch/i,
    );
  });

  it('should reject malformed state formats', () => {
    expect(() => service.validateState('', tenantId, 'GITHUB')).toThrow(/missing or empty/i);
    expect(() =>
      service.validateState('not-valid-dot-separated-state', tenantId, 'GITHUB'),
    ).toThrow(/malformed/i);
  });
});
