import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { DependencyCheck } from '@nexora/contracts';
import { StructuredLoggerService } from '@nexora/observability';
import type {
  ObjectData,
  ObjectMetadata,
  PresignedUrlResult,
  StorageService,
} from './storage.interface';

@Injectable()
export class S3StorageService implements StorageService, OnModuleInit {
  private readonly s3Client: S3Client;
  private readonly bucketName: string;
  private readonly defaultExpirySeconds = 900; // 15 minutes

  constructor(
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    private readonly logger: StructuredLoggerService,
  ) {
    this.bucketName = env.S3_BUCKET || 'nexora-documents';

    const clientConfig: ConstructorParameters<typeof S3Client>[0] = {
      region: env.S3_REGION || 'us-east-1',
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    };

    if (env.S3_ENDPOINT) {
      clientConfig.endpoint = env.S3_ENDPOINT;
    }

    if (env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
      clientConfig.credentials = {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      };
    }

    this.s3Client = new S3Client(clientConfig);
  }

  async onModuleInit(): Promise<void> {
    if (this.env.STORAGE_DRIVER === 'memory') {
      return;
    }
    await this.ensureBucketExists();
  }

  async ensureBucketExists(): Promise<void> {
    try {
      await this.s3Client.send(new HeadBucketCommand({ Bucket: this.bucketName }));
      this.logger.log(`S3 bucket verified: ${this.bucketName}`, S3StorageService.name);
    } catch {
      // If bucket does not exist, attempt to create it (useful for local MinIO / LocalStack)
      try {
        await this.s3Client.send(new CreateBucketCommand({ Bucket: this.bucketName }));
        this.logger.log(`S3 bucket created: ${this.bucketName}`, S3StorageService.name);
      } catch (createErr) {
        this.logger.warn(
          `Could not create bucket ${this.bucketName}: ${createErr instanceof Error ? createErr.message : String(createErr)}`,
          S3StorageService.name,
        );
      }
    }
  }

  async generateUploadUrl(
    key: string,
    mimeType: string,
    expiresInSeconds = this.defaultExpirySeconds,
  ): Promise<PresignedUrlResult> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      ContentType: mimeType,
    });

    const url = await getSignedUrl(this.s3Client, command, {
      expiresIn: expiresInSeconds,
    });

    return {
      url,
      expiresInSeconds,
    };
  }

  async generateDownloadUrl(
    key: string,
    expiresInSeconds = this.defaultExpirySeconds,
  ): Promise<PresignedUrlResult> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    const url = await getSignedUrl(this.s3Client, command, {
      expiresIn: expiresInSeconds,
    });

    return {
      url,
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

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    });

    await this.s3Client.send(command);
  }

  async getObject(key: string): Promise<ObjectData> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    const response = await this.s3Client.send(command);
    if (!response.Body) {
      throw new Error(`Empty response body for S3 key: ${key}`);
    }

    const byteArray = await response.Body.transformToByteArray();
    const data = Buffer.from(byteArray);

    return {
      data,
      mimeType: response.ContentType || 'application/octet-stream',
      sizeBytes: response.ContentLength ?? data.length,
    };
  }

  async headObject(key: string): Promise<ObjectMetadata> {
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucketName,
        Key: key,
      });

      const response = await this.s3Client.send(command);
      return {
        exists: true,
        sizeBytes: response.ContentLength,
        mimeType: response.ContentType,
        eTag: response.ETag,
        lastModified: response.LastModified,
      };
    } catch (err) {
      const errorName = (err as { name?: string }).name;
      if (errorName === 'NotFound' || errorName === 'NoSuchKey') {
        return { exists: false };
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const command = new DeleteObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    await this.s3Client.send(command);
  }

  async checkHealth(): Promise<DependencyCheck> {
    const start = performance.now();
    try {
      await this.s3Client.send(new HeadBucketCommand({ Bucket: this.bucketName }));
      return {
        status: 'up',
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return {
        status: 'down',
        latencyMs: Math.round(performance.now() - start),
        message: err instanceof Error ? err.message : 'S3 bucket check failed',
      };
    }
  }
}
