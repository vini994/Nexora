import { Injectable } from '@nestjs/common';
import type { DependencyCheck } from '@nexora/contracts';
import type {
  ObjectData,
  ObjectMetadata,
  PresignedUrlResult,
  StorageService,
} from './storage.interface';

interface StoredObject {
  data: Buffer;
  mimeType: string;
  sizeBytes: number;
  lastModified: Date;
}

@Injectable()
export class MemoryStorageService implements StorageService {
  private readonly storage = new Map<string, StoredObject>();

  async generateUploadUrl(
    key: string,
    mimeType: string,
    expiresInSeconds = 900,
  ): Promise<PresignedUrlResult> {
    return {
      url: `http://localhost:9000/nexora-documents/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=${expiresInSeconds}`,
      expiresInSeconds,
    };
  }

  async generateDownloadUrl(key: string, expiresInSeconds = 900): Promise<PresignedUrlResult> {
    return {
      url: `http://localhost:9000/nexora-documents/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=${expiresInSeconds}`,
      expiresInSeconds,
    };
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    mimeType: string,
  ): Promise<void> {
    const buffer = Buffer.isBuffer(body)
      ? body
      : typeof body === 'string'
        ? Buffer.from(body, 'utf8')
        : Buffer.from(body);

    this.storage.set(key, {
      data: buffer,
      mimeType,
      sizeBytes: buffer.length,
      lastModified: new Date(),
    });
  }

  async getObject(key: string): Promise<ObjectData> {
    const obj = this.storage.get(key);
    if (!obj) {
      throw new Error(`NoSuchKey: The specified key does not exist (${key})`);
    }
    return {
      data: obj.data,
      mimeType: obj.mimeType,
      sizeBytes: obj.sizeBytes,
    };
  }

  async headObject(key: string): Promise<ObjectMetadata> {
    const obj = this.storage.get(key);
    if (!obj) {
      return { exists: false };
    }
    return {
      exists: true,
      sizeBytes: obj.sizeBytes,
      mimeType: obj.mimeType,
      lastModified: obj.lastModified,
    };
  }

  async deleteObject(key: string): Promise<void> {
    this.storage.delete(key);
  }

  async checkHealth(): Promise<DependencyCheck> {
    return {
      status: 'up',
      latencyMs: 1,
    };
  }

  clear(): void {
    this.storage.clear();
  }
}
