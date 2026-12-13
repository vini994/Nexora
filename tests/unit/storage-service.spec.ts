import { randomBytes } from 'node:crypto';
import { validateEnv } from '@nexora/config';
import { StructuredLoggerService } from '@nexora/observability';
import { S3StorageService } from '../../packages/storage/src/s3-storage.service';
import { MemoryStorageService } from '../../packages/storage/src/memory-storage.service';
import {
  buildDocumentStorageKey,
  sanitizeFileName,
} from '../../packages/storage/src/storage-key.util';

describe('Storage & Storage Key Utilities', () => {
  describe('buildDocumentStorageKey & sanitizeFileName', () => {
    it('should generate a sanitized, partitioned storage key', () => {
      const tenantId = '00000000-0000-0000-0000-000000000001';
      const projectId = '00000000-0000-0000-0000-000000000002';
      const documentId = '00000000-0000-0000-0000-000000000003';
      const originalName = 'my report / proposal (v2).pdf';

      const key = buildDocumentStorageKey(tenantId, projectId, documentId, originalName);

      expect(key).toBe(
        `tenants/${tenantId}/projects/${projectId}/documents/${documentId}/my_report_-_proposal_(v2).pdf`,
      );
      expect(key).not.toContain('..');
      expect(key).not.toContain('//');
    });

    it('should sanitize path traversal attempts in file names', () => {
      const sanitized = sanitizeFileName('../../../etc/passwd');
      expect(sanitized).toBe('.-.-.-etc-passwd');
      expect(sanitized).not.toContain('..');
    });

    it('should handle special characters and whitespace', () => {
      const sanitized = sanitizeFileName('file name with |<> chars.txt');
      expect(sanitized).toBe('file_name_with_---_chars.txt');
    });
  });

  it('signs upload length and overwrite prevention without signing an empty-body checksum', async () => {
    const storage = new S3StorageService(
      validateEnv({
        NODE_ENV: 'test',
        S3_ENDPOINT: 'http://127.0.0.1:9000',
        S3_ACCESS_KEY_ID: randomBytes(12).toString('hex'),
        S3_SECRET_ACCESS_KEY: randomBytes(24).toString('hex'),
      }),
      new StructuredLoggerService({ serviceName: 'storage-test', level: 'silent' }),
    );
    const upload = await storage.generateUploadUrl('docs/size.txt', 'text/plain', 900, 12);
    const query = new URL(upload.url).searchParams;
    expect(query.get('X-Amz-SignedHeaders')?.split(';')).toEqual(
      expect.arrayContaining(['content-length', 'if-none-match']),
    );
    expect(query.has('x-amz-checksum-crc32')).toBe(false);
  });

  describe('MemoryStorageService', () => {
    let storage: MemoryStorageService;

    beforeEach(() => {
      storage = new MemoryStorageService();
    });

    it('should generate presigned upload and download URLs', async () => {
      const upload = await storage.generateUploadUrl('test/key.txt', 'text/plain', 300);
      expect(upload.url).toContain('/nexora-documents/test/key.txt');
      expect(upload.expiresInSeconds).toBe(300);

      const download = await storage.generateDownloadUrl('test/key.txt', 600);
      expect(download.url).toContain('/nexora-documents/test/key.txt');
      expect(download.expiresInSeconds).toBe(600);
    });

    it('should store and retrieve objects in memory', async () => {
      const payload = Buffer.from('Binary file payload');
      await storage.putObject('docs/doc1.bin', payload, 'application/octet-stream');

      const retrieved = await storage.getObject('docs/doc1.bin');
      expect(retrieved.data.toString()).toBe('Binary file payload');
      expect(retrieved.sizeBytes).toBe(payload.length);
      expect(retrieved.mimeType).toBe('application/octet-stream');

      const head = await storage.headObject('docs/doc1.bin');
      expect(head.exists).toBe(true);
      expect(head.sizeBytes).toBe(payload.length);
    });

    it('should report non-existent objects in headObject', async () => {
      const head = await storage.headObject('nonexistent.txt');
      expect(head.exists).toBe(false);
      expect(head.sizeBytes).toBeUndefined();
    });

    it('should delete objects and reflect deletion', async () => {
      await storage.putObject('temp.txt', 'content', 'text/plain');
      expect((await storage.headObject('temp.txt')).exists).toBe(true);

      await storage.deleteObject('temp.txt');
      expect((await storage.headObject('temp.txt')).exists).toBe(false);
    });

    it('should report healthy dependency check', async () => {
      const health = await storage.checkHealth();
      expect(health.status).toBe('up');
      expect(health.latencyMs).toBeDefined();
    });
  });
});
