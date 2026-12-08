import { sortDirection } from '../../read-pagination';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppException } from '@nexora/common';
import type {
  ActorContext,
  ConfirmUploadResponse,
  CreateUploadUrlResponse,
  DocumentChunkResponse,
  DocumentResponse,
  DocumentUploadedPayload,
  GetDownloadUrlResponse,
  TenantContext,
} from '@nexora/contracts';
import {
  BackgroundJobsService,
  EntitlementService,
  OutboxService,
  PrismaService,
  type JobClaim,
} from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import {
  STORAGE_SERVICE_TOKEN,
  type StorageService,
  buildDocumentStorageKey,
} from '@nexora/storage';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import { ActivityService } from '../activity/activity.service';
import { AuditService } from '../audit/audit.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';
import type { CreateUploadUrlDto, ListDocumentsQueryDto } from './documents.dto';

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
    private readonly auditService: AuditService,
    private readonly activityService: ActivityService,
    private readonly projectAuth: ProjectAuthorizationService,
    private readonly logger: StructuredLoggerService,
    private readonly entitlements: EntitlementService,
    private readonly jobs: BackgroundJobsService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    @Inject(STORAGE_SERVICE_TOKEN) private readonly storage: StorageService,
  ) {}

  async createUploadUrl(
    actor: ActorContext,
    tenant: TenantContext,
    dto: CreateUploadUrlDto,
  ): Promise<CreateUploadUrlResponse> {
    await this.projectAuth.assertProjectAccess(actor, tenant, dto.projectId, ['OWNER', 'EDITOR']);

    if (dto.sizeBytes > this.env.MAX_FILE_SIZE_BYTES)
      throw new AppException('File is too large', 'FILE_TOO_LARGE', HttpStatus.PAYLOAD_TOO_LARGE);
    const documentId = randomUUID();
    const storageKey = buildDocumentStorageKey(
      tenant.tenantId,
      dto.projectId,
      documentId,
      dto.name,
    );

    const { url, expiresInSeconds } = await this.storage.generateUploadUrl(
      storageKey,
      dto.mimeType,
      900,
      dto.sizeBytes,
    );

    await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenant.tenantId);
      if (
        !(await tx.tenant.findFirst({
          where: { id: tenant.tenantId, status: 'ACTIVE' },
          select: { id: true },
        }))
      )
        throw new AppException('Workspace unavailable', 'TENANT_INACTIVE', HttpStatus.FORBIDDEN);
      await this.entitlements.reserveResource(
        tx,
        tenant.tenantId,
        'documentBytes',
        BigInt(dto.sizeBytes),
        'DOCUMENTS',
      );
      await tx.document.create({
        data: {
          id: documentId,
          tenantId: tenant.tenantId,
          projectId: dto.projectId,
          name: dto.name.trim(),
          mimeType: dto.mimeType,
          sizeBytes: BigInt(dto.sizeBytes),
          storageKey,
          uploadedBy: actor.userId,
          status: 'UPLOADING',
        },
      });
      await this.jobs.enqueue(tx, {
        tenantId: tenant.tenantId,
        kind: 'DOCUMENT_UPLOAD_EXPIRE',
        key: documentId,
        scheduledAt: new Date(Date.now() + (expiresInSeconds + 60) * 1000),
        timeoutMs: 20000,
      });
    });

    this.logger.log(
      `Generated presigned upload URL for document ${documentId} (key: ${storageKey})`,
      DocumentsService.name,
    );

    return {
      documentId,
      uploadUrl: url,
      requiredHeaders: { 'If-None-Match': '*', 'Content-Type': dto.mimeType },
      storageKey,
      expiresInSeconds,
    };
  }

  async confirmUpload(
    actor: ActorContext,
    tenant: TenantContext,
    documentId: string,
  ): Promise<ConfirmUploadResponse> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
    });

    if (!document || document.deletedAt !== null) {
      throw new AppException('Document not found', 'DOCUMENT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (document.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant document access forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, document.projectId, [
      'OWNER',
      'EDITOR',
    ]);

    if (
      document.status === 'UPLOADED' ||
      document.status === 'PROCESSING' ||
      (document.status === 'PROCESSED' && document.scannedAt)
    ) {
      return this.mapConfirmResponse(document);
    }

    // Verify binary object exists in storage
    const head = await this.storage.headObject(document.storageKey);
    if (!head.exists) {
      throw new AppException(
        'Document file was not found in storage. Ensure the upload completed.',
        'DOCUMENT_FILE_MISSING',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (head.sizeBytes === undefined || BigInt(head.sizeBytes) !== document.sizeBytes) {
      throw new AppException(
        'Uploaded file size differs from the reserved size',
        'DOCUMENT_SIZE_MISMATCH',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.entitlements.lock(tx, tenant.tenantId);
      await this.entitlements.requireFeature(tenant.tenantId, 'DOCUMENTS', tx);
      const existing = await tx.document.findFirstOrThrow({
        where: { id: documentId, tenantId: tenant.tenantId, deletedAt: null },
      });
      if (existing.storageQuotaReleasedAt || existing.errorReason === 'UPLOAD_EXPIRED')
        throw new AppException('Upload reservation expired', 'UPLOAD_EXPIRED', HttpStatus.CONFLICT);
      if (
        existing.status === 'UPLOADED' ||
        existing.status === 'PROCESSING' ||
        (existing.status === 'PROCESSED' && existing.scannedAt)
      )
        return existing;
      const doc = await tx.document.update({
        where: { id: documentId },
        data: {
          status: 'UPLOADED',
        },
      });

      const outboxPayload: DocumentUploadedPayload = {
        documentId: doc.id,
        tenantId: doc.tenantId,
        projectId: doc.projectId,
        storageKey: doc.storageKey,
        name: doc.name,
        mimeType: doc.mimeType,
        sizeBytes: Number(doc.sizeBytes),
        uploadedBy: doc.uploadedBy,
      };

      await this.outboxService.create(tx, {
        tenantId: tenant.tenantId,
        eventType: 'document.uploaded',
        version: 1,
        aggregateType: 'DOCUMENT',
        aggregateId: doc.id,
        payload: outboxPayload,
      });

      return doc;
    });

    await this.auditService.record({
      action: 'document.uploaded',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'document',
      targetId: updated.id,
      metadata: {
        projectId: updated.projectId,
        storageKey: updated.storageKey,
      },
    });

    await this.activityService.record({
      tenantId: tenant.tenantId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'document.uploaded',
      entityType: 'DOCUMENT',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        mimeType: updated.mimeType,
        sizeBytes: Number(updated.sizeBytes),
      },
      projectId: updated.projectId,
    });

    return this.mapConfirmResponse(updated);
  }

  async expireUpload(job: JobClaim) {
    const upload = await this.jobs.fenced(job, async (tx) => {
      await this.entitlements.lock(tx, job.tenantId);
      const document = await tx.document.findFirst({
        where: { id: job.key, tenantId: job.tenantId },
      });
      if (
        !document ||
        document.storageQuotaReleasedAt ||
        (document.status !== 'UPLOADING' && document.errorReason !== 'UPLOAD_EXPIRED')
      )
        return null;
      await tx.document.update({
        where: { id: document.id },
        data: { status: 'FAILED', errorReason: 'UPLOAD_EXPIRED' },
      });
      return { id: document.id, key: document.storageKey };
    });
    if (upload === undefined) return;
    if (upload) await this.storage.deleteObject(upload.key);
    return this.jobs.complete(job, async (tx) => {
      if (upload)
        await tx.document.updateMany({
          where: { id: upload.id, tenantId: job.tenantId, errorReason: 'UPLOAD_EXPIRED' },
          data: { storageQuotaReleasedAt: new Date() },
        });
      return { expired: Boolean(upload) };
    });
  }

  async getById(
    actor: ActorContext,
    tenant: TenantContext,
    documentId: string,
  ): Promise<DocumentResponse> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        _count: {
          select: { chunks: true },
        },
      },
    });

    if (!document || document.deletedAt !== null) {
      throw new AppException('Document not found', 'DOCUMENT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (document.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant document access forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, document.projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    return this.mapDocumentResponse(document);
  }

  async getDownloadUrl(
    actor: ActorContext,
    tenant: TenantContext,
    documentId: string,
  ): Promise<GetDownloadUrlResponse> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
    });

    if (!document || document.deletedAt !== null) {
      throw new AppException('Document not found', 'DOCUMENT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (document.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant document access forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, document.projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    if (document.status !== 'PROCESSED' || !document.scannedAt) {
      throw new AppException(
        'Document is quarantined pending a successful scan',
        'DOCUMENT_NOT_READY',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { url, expiresInSeconds } = await this.storage.generateDownloadUrl(
      document.storageKey,
      120,
      true,
    );

    return {
      documentId: document.id,
      downloadUrl: url,
      expiresInSeconds,
      fileName: document.name,
      mimeType: document.mimeType,
    };
  }

  async list(
    actor: ActorContext,
    tenant: TenantContext,
    query: ListDocumentsQueryDto,
  ): Promise<{ items: DocumentResponse[]; nextCursor: string | null; hasMore: boolean }> {
    if (query.projectId) {
      await this.projectAuth.assertProjectAccess(actor, tenant, query.projectId, [
        'OWNER',
        'EDITOR',
        'COMMENTER',
        'VIEWER',
      ]);
    }

    const limit = query.limit ?? 20;

    const direction = sortDirection(query);
    const where = {
      tenantId: tenant.tenantId,
      ...(query.q?.trim()
        ? { name: { contains: query.q.trim(), mode: 'insensitive' as const } }
        : {}),
      deletedAt: null,
      project: {
        tenantId: tenant.tenantId,
        deletedAt: null,
        ...(tenant.role === 'ADMIN' || tenant.role === 'OWNER'
          ? {}
          : { members: { some: { userId: actor.userId } } }),
      },
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    if (
      query.cursor &&
      !(await this.prisma.document.findFirst({
        where: { ...where, id: query.cursor },
        select: { id: true },
      }))
    )
      throw new AppException(
        'Document cursor unavailable',
        'INVALID_CURSOR',
        HttpStatus.BAD_REQUEST,
      );
    const items = await this.prisma.document.findMany({
      where,
      include: {
        _count: {
          select: { chunks: true },
        },
      },
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: direction }, { id: direction }],
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? (pageItems[pageItems.length - 1]?.id ?? null) : null;

    return {
      items: pageItems.map((doc) => this.mapDocumentResponse(doc)),
      nextCursor,
      hasMore,
    };
  }

  async delete(
    actor: ActorContext,
    tenant: TenantContext,
    documentId: string,
  ): Promise<{ success: boolean }> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
    });

    if (!document || document.deletedAt !== null) {
      throw new AppException('Document not found', 'DOCUMENT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (document.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant document access forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, document.projectId, [
      'OWNER',
      'EDITOR',
    ]);

    await this.prisma.document.update({
      where: { id: documentId },
      data: { deletedAt: new Date() },
    });

    await this.auditService.record({
      action: 'document.deleted',
      tenantId: tenant.tenantId,
      actorUserId: actor.userId,
      targetType: 'document',
      targetId: document.id,
      metadata: { projectId: document.projectId },
    });

    return { success: true };
  }

  async getChunks(
    actor: ActorContext,
    tenant: TenantContext,
    documentId: string,
  ): Promise<DocumentChunkResponse[]> {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
    });

    if (!document || document.deletedAt !== null) {
      throw new AppException('Document not found', 'DOCUMENT_NOT_FOUND', HttpStatus.NOT_FOUND);
    }

    if (document.tenantId !== tenant.tenantId) {
      throw new AppException(
        'Cross-tenant document access forbidden',
        'CROSS_TENANT_ACCESS_DENIED',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.projectAuth.assertProjectAccess(actor, tenant, document.projectId, [
      'OWNER',
      'EDITOR',
      'COMMENTER',
      'VIEWER',
    ]);

    const chunks = await this.prisma.documentChunk.findMany({
      where: {
        documentId,
        tenantId: tenant.tenantId,
      },
      orderBy: { chunkIndex: 'asc' },
    });

    return chunks.map((chunk) => ({
      id: chunk.id,
      documentId: chunk.documentId,
      chunkIndex: chunk.chunkIndex,
      content: chunk.content,
      tokenCount: chunk.tokenCount,
      metadata: chunk.metadata as Record<string, unknown> | null,
      createdAt: chunk.createdAt.toISOString(),
    }));
  }

  private mapDocumentResponse(doc: {
    id: string;
    tenantId: string;
    projectId: string;
    name: string;
    mimeType: string;
    sizeBytes: bigint;
    storageKey: string;
    uploadedBy: string;
    status: string;
    errorReason: string | null;
    createdAt: Date;
    updatedAt: Date;
    _count?: { chunks: number };
  }): DocumentResponse {
    return {
      id: doc.id,
      tenantId: doc.tenantId,
      projectId: doc.projectId,
      name: doc.name,
      mimeType: doc.mimeType,
      sizeBytes: Number(doc.sizeBytes),
      storageKey: doc.storageKey,
      uploadedBy: doc.uploadedBy,
      status: doc.status as DocumentResponse['status'],
      errorReason: doc.errorReason,
      chunkCount: doc._count?.chunks ?? 0,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  private mapConfirmResponse(doc: {
    id: string;
    tenantId: string;
    projectId: string;
    name: string;
    mimeType: string;
    sizeBytes: bigint;
    storageKey: string;
    status: string;
    createdAt: Date;
  }): ConfirmUploadResponse {
    return {
      id: doc.id,
      tenantId: doc.tenantId,
      projectId: doc.projectId,
      name: doc.name,
      mimeType: doc.mimeType,
      sizeBytes: Number(doc.sizeBytes),
      storageKey: doc.storageKey,
      status: doc.status as ConfirmUploadResponse['status'],
      createdAt: doc.createdAt.toISOString(),
    };
  }
}
