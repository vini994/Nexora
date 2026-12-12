import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { verifyPassword } from '@nexora/auth';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import {
  BackgroundJobsService,
  EntitlementService,
  OutboxService,
  PrismaService,
  type JobClaim,
} from '@nexora/database';
import { PermanentError } from '@nexora/events';
import {
  buildMeetingRecordingKey,
  MANAGED_RECORDING_PREFIX,
  STORAGE_SERVICE_TOKEN,
  type StorageService,
} from '@nexora/storage';
import { AuditService } from '../audit/audit.service';

export const exportCollections = [
  'projects',
  'tasks',
  'documents',
  'comments',
  'memberships',
  'meetings',
] as const;
export type ExportCollection = (typeof exportCollections)[number];

@Injectable()
export class GovernanceService {
  constructor(
    private readonly db: PrismaService,
    private readonly jobs: BackgroundJobsService,
    private readonly locks: EntitlementService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    @Inject(STORAGE_SERVICE_TOKEN) private readonly storage: StorageService,
  ) {}

  async settings(tenantId: string) {
    return this.db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { deletedDocumentRetentionDays: true },
    });
  }

  async updateRetention(actor: ActorContext, tenantId: string, days: number | null) {
    return this.db.$transaction(async (tx) => {
      await this.locks.lock(tx, tenantId);
      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: { deletedDocumentRetentionDays: days },
        select: { deletedDocumentRetentionDays: true },
      });
      await this.audit.record(
        {
          action: 'governance.retention_changed',
          tenantId,
          actorUserId: actor.userId,
          metadata: updated,
        },
        tx,
      );
      return updated;
    });
  }

  async export(
    actor: ActorContext,
    tenantId: string,
    collection: ExportCollection,
    after?: string,
  ) {
    const where = { tenantId, ...(after ? { id: { gt: after } } : {}) };
    const orderBy = { id: 'asc' as const };
    const take = 26;
    const db = this.db;
    const records = await (() => {
      switch (collection) {
        case 'projects':
          return db.project.findMany({ where, orderBy, take });
        case 'tasks':
          return db.task.findMany({ where, orderBy, take });
        case 'comments':
          return db.comment.findMany({ where, orderBy, take });
        case 'meetings':
          return db.meeting.findMany({
            where,
            orderBy,
            take,
            omit: {
              recordingUrl: true,
              recordingUploadId: true,
              recordingUploadSize: true,
              recordingUploadMime: true,
              recordingUploadExpiresAt: true,
              recordingEventId: true,
              recordingVerifiedAt: true,
            },
          });
        case 'memberships':
          return db.membership.findMany({
            where,
            orderBy,
            take,
            include: {
              user: { select: { email: true, name: true } },
            },
          });
        case 'documents':
          return db.document
            .findMany({
              where,
              orderBy,
              take,
              select: {
                id: true,
                projectId: true,
                name: true,
                mimeType: true,
                status: true,
                sizeBytes: true,
                uploadedBy: true,
                createdAt: true,
                deletedAt: true,
              },
            })
            .then((docs) => docs.map((doc) => ({ ...doc, sizeBytes: doc.sizeBytes.toString() })));
      }
    })();
    await this.audit.record({
      action: 'governance.workspace_exported',
      tenantId,
      actorUserId: actor.userId,
      metadata: { collection },
    });
    return {
      collection,
      records: records.slice(0, 25),
      next: records.length > 25 ? (records[24]?.id ?? null) : null,
    };
  }

  async requestDeletion(
    actor: ActorContext,
    tenant: TenantContext,
    slug: string,
    password: string,
  ) {
    if (slug !== tenant.slug)
      throw new BadRequestException('Workspace confirmation does not match');
    const user = await this.db.user.findFirst({
      where: { id: actor.userId, status: 'ACTIVE' },
      select: { passwordHash: true },
    });
    if (!user || !(await verifyPassword(password, user.passwordHash)))
      throw new ForbiddenException('Reauthentication is required');
    const tenantId = tenant.tenantId;
    return this.db.$transaction(async (tx) => {
      await this.locks.lock(tx, tenantId);
      const admin = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM memberships
        WHERE tenant_id=${tenantId}::uuid AND user_id=${actor.userId}::uuid AND role='OWNER' AND status='ACTIVE' FOR UPDATE`;
      const samePassword = await tx.user.findFirst({
        where: { id: actor.userId, status: 'ACTIVE', passwordHash: user.passwordHash },
        select: { id: true },
      });
      if (!admin.length || !samePassword)
        throw new ForbiddenException('Current owner approval is required');
      const [integration, billing] = await Promise.all([
        tx.integration.count({ where: { tenantId, status: { not: 'DISCONNECTED' } } }),
        tx.billingAccount.findUnique({ where: { tenantId } }),
      ]);
      if (
        integration ||
        (billing?.subscriptionId && billing.status !== 'CANCELED') ||
        (billing?.checkoutExpiresAt && billing.checkoutExpiresAt > new Date())
      )
        throw new ConflictException('Resolve integrations and billing before workspace deletion');
      const scheduledAt = new Date(Date.now() + 30 * 60000);
      const updated = await tx.tenant.updateMany({
        where: { id: tenantId, status: 'ACTIVE', slug },
        data: { status: 'SUSPENDED', deletionScheduledAt: scheduledAt },
      });
      if (!updated.count) throw new ConflictException('Workspace state changed');
      await tx.authSession.updateMany({
        where: { tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        { action: 'governance.deletion_requested', tenantId, actorUserId: actor.userId },
        tx,
      );
      await this.outbox.create(tx, {
        tenantId,
        aggregateType: 'GOVERNANCE',
        aggregateId: tenantId,
        eventType: 'governance.deletion_requested',
        payload: { scheduledAt: scheduledAt.toISOString() },
      });
      await this.jobs.enqueue(tx, {
        tenantId,
        kind: 'WORKSPACE_DELETE',
        key: 'confirmed',
        scheduledAt,
        maxAttempts: 5,
        timeoutMs: 120000,
      });
      return { scheduledAt };
    });
  }

  async execute(job: JobClaim) {
    const { tenantId } = job;
    const tenant = await this.db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) return;
    const deletion = job.kind === 'WORKSPACE_DELETE';
    if (
      deletion
        ? tenant.status !== 'SUSPENDED' ||
          !tenant.deletionScheduledAt ||
          tenant.deletionScheduledAt > new Date()
        : tenant.status !== 'ACTIVE'
    )
      throw new PermanentError('Governance scope unavailable');
    const days = tenant.deletedDocumentRetentionDays;
    if (!deletion && days === null) return this.jobs.complete(job, async () => ({ expired: 0 }));
    const cutoff = new Date(Date.now() - (days ?? 0) * 86400000);
    const docs = await this.db.document.findMany({
      where: {
        tenantId,
        storageQuotaReleasedAt: null,
        ...(deletion ? {} : { deletedAt: { lte: cutoff } }),
      },
      select: { id: true, storageKey: true },
      orderBy: { id: 'asc' },
      take: 16,
    });
    for (const document of docs) {
      if (!document.storageKey.startsWith(`tenants/${tenantId}/projects/`))
        throw new PermanentError('Document storage scope mismatch');
      if (!(await this.jobs.fenced(job, async () => true))) return;
      await this.storage.deleteObject(document.storageKey);
      await this.jobs.fenced(job, async (tx) => {
        await tx.document.updateMany({
          where: { id: document.id, tenantId, storageQuotaReleasedAt: null },
          data: { storageQuotaReleasedAt: new Date(), scannedAt: null },
        });
        if (!deletion)
          await tx.documentChunk.deleteMany({ where: { documentId: document.id, tenantId } });
      });
    }
    if (!deletion) return this.jobs.complete(job, async () => ({ expired: docs.length }));
    const mediaWhere = {
      tenantId,
      OR: [
        { recordingUrl: { startsWith: MANAGED_RECORDING_PREFIX } },
        { recordingUploadId: { not: null } },
      ],
    };
    const meetings = await this.db.meeting.findMany({
      where: mediaWhere,
      select: { id: true, recordingUrl: true, recordingUploadId: true },
      orderBy: { id: 'asc' },
      take: 16,
    });
    for (const meeting of meetings) {
      const stored = meeting.recordingUrl?.startsWith(MANAGED_RECORDING_PREFIX)
        ? meeting.recordingUrl.slice(MANAGED_RECORDING_PREFIX.length)
        : null;
      for (const uploadId of new Set([stored, meeting.recordingUploadId])) {
        if (!uploadId) continue;
        if (!(await this.jobs.fenced(job, async () => true))) return;
        await this.storage.deleteObject(buildMeetingRecordingKey(tenantId, meeting.id, uploadId));
      }
      await this.jobs.fenced(job, (tx) =>
        tx.meeting.updateMany({
          where: { tenantId, id: meeting.id },
          data: {
            ...(stored ? { recordingUrl: null, recordingVerifiedAt: null } : {}),
            recordingUploadId: null,
            recordingUploadSize: null,
            recordingUploadMime: null,
            recordingUploadExpiresAt: null,
          },
        }),
      );
    }
    if (docs.length === 16 || meetings.length === 16)
      return this.jobs.complete(job, async (tx) => {
        await this.jobs.enqueue(tx, {
          tenantId,
          kind: 'WORKSPACE_DELETE',
          key: `batch:${docs[15]?.id ?? ''}:${meetings[15]?.id ?? ''}`,
          maxAttempts: 5,
          timeoutMs: 120000,
        });
        return { removed: docs.length };
      });
    // The job belongs to the tenant and is removed by the tenant foreign key on success.
    return this.jobs.fenced(job, async (tx) => {
      await this.locks.lock(tx, tenantId);
      const current = await tx.tenant.findFirst({
        where: { id: tenantId, status: 'SUSPENDED', deletionScheduledAt: { lte: new Date() } },
        select: { id: true },
      });
      if (!current) throw new PermanentError('Deletion is no longer authorized');
      if (
        (await tx.document.count({ where: { tenantId, storageQuotaReleasedAt: null } })) ||
        (await tx.meeting.count({ where: mediaWhere }))
      )
        throw new Error('Workspace object cleanup is incomplete');
      await tx.processedEvent.deleteMany({ where: { tenantId } });
      await tx.deadLetterEvent.deleteMany({ where: { tenantId } });
      await tx.auditLog.deleteMany({ where: { tenantId } });
      await this.audit.record(
        { action: 'governance.workspace_deleted', targetType: 'tenant', targetId: tenantId },
        tx,
      );
      await tx.tenant.delete({ where: { id: tenantId, status: 'SUSPENDED' } });
      return { deleted: true };
    });
  }
}
