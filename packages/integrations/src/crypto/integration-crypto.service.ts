import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { StructuredLoggerService } from '@nexora/observability';

export interface EncryptedPayload {
  iv: string;
  tag: string;
  ciphertext: string;
  version: number;
}

@Injectable()
export class IntegrationCryptoService {
  private readonly keys: Map<number, Buffer>;
  private readonly version: number;
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-integrations',
    level: 'info',
  });

  constructor(@Inject(APP_ENV_TOKEN) private readonly env: AppEnv) {
    const local = ['development', 'test'].includes(env.NODE_ENV);
    const legacy =
      env.INTEGRATION_ENCRYPTION_KEY ??
      (local
        ? (env.JWT_SECRET ?? 'nexora-dev-default-integration-encryption-key-32b!')
        : undefined);
    this.version = env.INTEGRATION_KEY_VERSION ?? 1;
    const ring: unknown = env.INTEGRATION_KEYRING ? JSON.parse(env.INTEGRATION_KEYRING) : {};
    if (!ring || typeof ring !== 'object' || Array.isArray(ring))
      throw new Error('Invalid integration credential keyring');
    this.keys = new Map();
    if (legacy) this.keys.set(1, createHash('sha256').update(legacy).digest());
    for (const [version, secret] of Object.entries(ring)) {
      if (
        !/^[1-9][0-9]{0,4}$/.test(version) ||
        typeof secret !== 'string' ||
        !/^([0-9a-fA-F]{64})$/.test(secret)
      )
        throw new Error('Invalid integration credential keyring entry');
      this.keys.set(Number(version), Buffer.from(secret, 'hex'));
    }
  }

  /**
   * Encrypts sensitive credentials with AES-256-GCM.
   * Cryptographically binds the ciphertext to the tenantId via AAD (Additional Authenticated Data).
   */
  encrypt(plainTextOrObject: string | Record<string, unknown>, tenantId: string): string {
    const serialized =
      typeof plainTextOrObject === 'string' ? plainTextOrObject : JSON.stringify(plainTextOrObject);

    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(this.version), iv);
    cipher.setAAD(this.context(tenantId, this.version));

    const encrypted = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    const payload: EncryptedPayload = {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
      version: this.version,
    };

    return JSON.stringify(payload);
  }

  /**
   * Decrypts encrypted credentials, verifying AES-256-GCM auth tag and tenantId AAD.
   */
  decrypt<T = Record<string, unknown>>(encryptedString: string, tenantId: string): T {
    try {
      const payload = JSON.parse(encryptedString) as EncryptedPayload;
      if (!payload.iv || !payload.tag || !payload.ciphertext) {
        throw new Error('Malformed encrypted payload');
      }

      const iv = Buffer.from(payload.iv, 'base64');
      const tag = Buffer.from(payload.tag, 'base64');
      const ciphertext = Buffer.from(payload.ciphertext, 'base64');

      const decipher = createDecipheriv('aes-256-gcm', this.key(payload.version), iv);
      decipher.setAAD(this.context(tenantId, payload.version));
      decipher.setAuthTag(tag);

      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString(
        'utf8',
      );

      try {
        return JSON.parse(decrypted) as T;
      } catch {
        return decrypted as unknown as T;
      }
    } catch {
      this.logger.warn('Integration credential decryption failed');
      throw new Error(`Credential decryption failed: invalid or tampered ciphertext`);
    }
  }

  private key(version: number) {
    const key = this.keys.get(version);
    if (!key) throw new Error('Integration credential key version unavailable');
    return key;
  }

  private context(tenantId: string, version: number) {
    return Buffer.from(
      version === 1 ? tenantId : `nexora-integration:${version}:${tenantId}`,
      'utf8',
    );
  }

  /**
   * Masks tokens for safe logging and diagnostics.
   * Never logs raw OAuth tokens or client secrets.
   */
  maskToken(token?: string | null): string {
    if (!token || typeof token !== 'string') return '[NONE]';
    if (token.length <= 8) return '***';
    const prefix = token.slice(0, 4);
    const suffix = token.slice(-4);
    return `${prefix}...${suffix}`;
  }

  /**
   * Deep sanitizer ensuring tokens/secrets are never printed in logs.
   */
  sanitizeForLog<T>(input: T): T {
    if (!input || typeof input !== 'object') {
      return input;
    }

    if (Array.isArray(input)) {
      return (input as unknown[]).map((item) => this.sanitizeForLog(item)) as unknown as T;
    }

    const sanitized: Record<string, unknown> = {};
    const sensitiveKeys = new Set([
      'token',
      'accesstoken',
      'access_token',
      'refreshtoken',
      'refresh_token',
      'secret',
      'clientsecret',
      'client_secret',
      'password',
      'encryptedcredentials',
      'encrypted_credentials',
      'webhook_secret',
      'webhooksecret',
    ]);

    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      const normalizedKey = key.toLowerCase().replace(/[-_]/g, '');
      if (sensitiveKeys.has(normalizedKey) && typeof value === 'string') {
        sanitized[key] = this.maskToken(value);
      } else if (value && typeof value === 'object') {
        sanitized[key] = this.sanitizeForLog(value);
      } else {
        sanitized[key] = value;
      }
    }

    return sanitized as T;
  }
}
