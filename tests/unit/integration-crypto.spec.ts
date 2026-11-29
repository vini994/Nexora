import type { AppEnv } from '../../packages/config/src';
import { IntegrationCryptoService } from '../../packages/integrations/src/crypto/integration-crypto.service';

describe('IntegrationCryptoService Unit Tests', () => {
  let service: IntegrationCryptoService;
  const mockEnv = {
    NODE_ENV: 'test',
    SERVICE_NAME: 'test',
    JWT_SECRET: 'test-jwt-secret-minimum-32-chars-for-testing!!',
    INTEGRATION_ENCRYPTION_KEY: 'test-custom-integration-encryption-key-32b!!',
  } as unknown as AppEnv;

  beforeEach(() => {
    service = new IntegrationCryptoService(mockEnv);
  });

  it('should encrypt and decrypt string credentials correctly with authenticated tenant binding', () => {
    const tenantId = '00000000-0000-0000-0000-000000000001';
    const plain = 'super-secret-oauth-token-12345';

    const encrypted = service.encrypt(plain, tenantId);
    expect(encrypted).toBeDefined();
    expect(encrypted).not.toContain(plain);

    const decrypted = service.decrypt<string>(encrypted, tenantId);
    expect(decrypted).toBe(plain);
  });

  it('should encrypt and decrypt structured object credentials correctly', () => {
    const tenantId = '00000000-0000-0000-0000-000000000001';
    const credentials = {
      accessToken: 'gho_secret_access_token_abc123',
      refreshToken: 'ghr_refresh_token_xyz987',
      expiresAt: '2026-11-14T12:00:00Z',
    };

    const encrypted = service.encrypt(credentials, tenantId);
    const decrypted = service.decrypt<typeof credentials>(encrypted, tenantId);

    expect(decrypted).toEqual(credentials);
  });

  it('should fail decryption if ciphertext is tampered with', () => {
    const tenantId = '00000000-0000-0000-0000-000000000001';
    const encrypted = service.encrypt('confidential', tenantId);

    const parsed = JSON.parse(encrypted);
    // Tamper with ciphertext
    parsed.ciphertext = Buffer.from('tampered-bytes').toString('base64');
    const tampered = JSON.stringify(parsed);

    expect(() => service.decrypt(tampered, tenantId)).toThrow(/decryption failed/i);
  });

  it('should fail decryption when attempting cross-tenant credential access (AAD mismatch)', () => {
    const tenantA = '00000000-0000-0000-0000-00000000000a';
    const tenantB = '00000000-0000-0000-0000-00000000000b';

    const encryptedForTenantA = service.encrypt('token-for-tenant-a', tenantA);

    // Cross-tenant injection attack: Tenant B attempts to decrypt Tenant A's ciphertext
    expect(() => service.decrypt(encryptedForTenantA, tenantB)).toThrow(/decryption failed/i);
  });

  it('should mask sensitive tokens properly without exposing full secret', () => {
    expect(service.maskToken('ghp_abcdef1234567890wxyz')).toBe('ghp_...wxyz');
    expect(service.maskToken('short')).toBe('***');
    expect(service.maskToken(null)).toBe('[NONE]');
    expect(service.maskToken(undefined)).toBe('[NONE]');
  });

  it('should sanitize deep log structures and mask tokens to prevent logging secrets', () => {
    const logData = {
      user: 'alice',
      credentials: {
        access_token: 'gho_1234567890abcdefghijklmn',
        refresh_token: 'ghr_9876543210zyxwvutsrqponm',
        clientId: 'public-client-id',
      },
      webhookSecret: 'secret-webhook-key-here',
      nested: [
        {
          token: 'sensitive-bearer-token-here',
          valid: true,
        },
      ],
    };

    const sanitized = service.sanitizeForLog(logData);

    expect(sanitized.credentials.access_token).toBe('gho_...klmn');
    expect(sanitized.credentials.refresh_token).toBe('ghr_...ponm');
    expect(sanitized.credentials.clientId).toBe('public-client-id');
    expect(sanitized.webhookSecret).toBe('secr...here');
    expect(sanitized.nested[0]?.token).toBe('sens...here');
    expect(sanitized.nested[0]?.valid).toBe(true);
  });
});
