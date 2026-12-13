import { randomBytes } from 'node:crypto';
import { redactSensitiveFields, redactSensitiveText, sanitizeContent } from '@nexora/common';
import { isRecordingReferenceAllowed, validateEnv } from '@nexora/config';
import { IntegrationCryptoService } from '@nexora/integrations';
import { DocumentScanService } from '../../apps/worker/src/services/document-scan.service';

describe('Phase 19 defensive validation', () => {
  it('reconstructs formatting and neutralizes malformed markup and encoded URL schemes', () => {
    expect(sanitizeContent('<a href="javascr&#x69;pt:alert(1)">click</a>')).not.toContain('href');
    expect(
      sanitizeContent('<a href=\'https://example.test/" onclick="bad\'>click</a>'),
    ).not.toContain('onclick');
    const malformed = sanitizeContent('<im<gg src=x onerror=bad()>g>');
    expect(malformed).not.toContain('<img');
  });

  it('redacts nested secrets and untrusted token markers', () => {
    expect(redactSensitiveText('api_key=ghp_fixturevalue1234567890')).toBe('api_key=[REDACTED]');
    expect(
      redactSensitiveFields({ request: { refresh_token: 'internal fixture' }, safe: 'keep' }),
    ).toEqual({ request: { refresh_token: '[REDACTED]' }, safe: 'keep' });
  });

  it('requires explicit recording origins outside local fixtures', () => {
    expect(
      isRecordingReferenceAllowed(
        'https://recordings.example.test/file',
        'https://recordings.example.test',
        false,
      ),
    ).toBe(true);
    expect(
      isRecordingReferenceAllowed(
        'https://recordings.example.test@another.example.test/file',
        'https://recordings.example.test',
        false,
      ),
    ).toBe(false);
    expect(isRecordingReferenceAllowed('http://127.0.0.1/file', undefined, false)).toBe(false);
    expect(
      isRecordingReferenceAllowed(
        'https://recordings.example.test/file?signature=fixture',
        'https://recordings.example.test',
        false,
      ),
    ).toBe(false);
  });

  it('rejects disguised binaries and quarantines when scanning is unavailable outside local mode', async () => {
    const local = new DocumentScanService(validateEnv({ NODE_ENV: 'test' }));
    await expect(local.inspect(Buffer.from('not PDF'), 'application/pdf')).rejects.toThrow(
      'FILE_TYPE_MISMATCH',
    );
    await expect(local.inspect(Buffer.from([0xff, 0x00]), 'text/plain')).rejects.toThrow(
      'INVALID_TEXT_ENCODING',
    );
    const deployed = new DocumentScanService(
      validateEnv({
        NODE_ENV: 'staging',
        EMBEDDING_PROVIDER: 'openai',
        EMBEDDING_API_KEY: 'fixture',
      }),
    );
    await expect(deployed.inspect(Buffer.from('some content'), 'text/plain')).rejects.toThrow(
      'MALWARE_SCAN_UNAVAILABLE',
    );
  });

  it('rotates the credential key version while allowing previously encrypted credentials to be read', () => {
    const legacy = randomBytes(32).toString('hex');
    const before = new IntegrationCryptoService(
      validateEnv({ NODE_ENV: 'test', INTEGRATION_ENCRYPTION_KEY: legacy }),
    );
    const after = new IntegrationCryptoService(
      validateEnv({
        NODE_ENV: 'test',
        INTEGRATION_ENCRYPTION_KEY: legacy,
        INTEGRATION_KEY_VERSION: 2,
        INTEGRATION_KEYRING: JSON.stringify({ 2: randomBytes(32).toString('hex') }),
      }),
    );
    const old = before.encrypt('fixture-value', 'tenant-fixture');
    expect(after.decrypt(old, 'tenant-fixture')).toBe('fixture-value');
    const newValue = after.encrypt('fixture-value', 'tenant-fixture');
    expect(JSON.parse(newValue)).toMatchObject({ version: 2 });
    expect(() => before.decrypt(newValue, 'tenant-fixture')).toThrow();
  });
});
