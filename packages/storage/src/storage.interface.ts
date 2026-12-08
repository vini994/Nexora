import type { DependencyCheck } from '@nexora/contracts';

export const STORAGE_SERVICE_TOKEN = Symbol('STORAGE_SERVICE_TOKEN');

export interface PresignedUrlResult {
  url: string;
  expiresInSeconds: number;
}

export interface ObjectMetadata {
  exists: boolean;
  sizeBytes?: number;
  mimeType?: string;
  eTag?: string;
  lastModified?: Date;
}

export interface ObjectData {
  data: Buffer;
  mimeType: string;
  sizeBytes: number;
}

export interface StorageService {
  generateUploadUrl(
    key: string,
    mimeType: string,
    expiresInSeconds?: number,
    sizeBytes?: number,
  ): Promise<PresignedUrlResult>;

  generateDownloadUrl(
    key: string,
    expiresInSeconds?: number,
    attachment?: boolean,
  ): Promise<PresignedUrlResult>;

  putObject(key: string, body: Buffer | Uint8Array | string, mimeType: string): Promise<void>;

  getObject(key: string, maxBytes?: number): Promise<ObjectData>;

  headObject(key: string): Promise<ObjectMetadata>;

  deleteObject(key: string): Promise<void>;

  checkHealth(): Promise<DependencyCheck>;
}
