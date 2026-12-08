import { ForbiddenException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  roleHasPermission,
  type ActorContext,
  type ProductBrief,
  type TenantContext,
} from '@nexora/contracts';
import { PrismaService, type Prisma } from '@nexora/database';
import { ContextService } from '../ai/context.service';
import { ProjectAuthorizationService } from '../projects/project-authorization.service';

export interface SourceReference {
  id: string;
  kind: 'BRIEF' | 'DOCUMENT' | 'CONTEXT';
  entityId?: string;
  updatedAt?: string;
}

const readRoles = ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;
@Injectable()
export class PlanningSourceService {
  constructor(
    private readonly db: PrismaService,
    private readonly authorization: ProjectAuthorizationService,
    private readonly context: ContextService,
  ) {}

  async identity(tenantId: string, userId: string, db: Prisma.TransactionClient = this.db) {
    if (db !== this.db) {
      await db.$queryRaw`SELECT m.id FROM memberships m JOIN tenants t ON t.id=m.tenant_id
        JOIN users u ON u.id=m.user_id WHERE m.tenant_id=${tenantId}::uuid AND m.user_id=${userId}::uuid
        FOR SHARE OF m, t, u`;
    }
    const member = await db.membership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        user: { status: 'ACTIVE' },
        tenant: { status: 'ACTIVE' },
      },
      include: { user: true, tenant: true },
    });
    if (!member) throw new ForbiddenException('Active tenant membership required');
    const tenant = {
      tenantId,
      role: member.role,
      name: member.tenant.name,
      slug: member.tenant.slug,
    };
    const actor = {
      userId,
      tenantId,
      role: member.role,
      email: member.user.email,
      name: member.user.name,
    };
    return { actor, tenant };
  }

  async documents(
    actor: ActorContext,
    tenant: TenantContext,
    input: ProductBrief,
    db: Prisma.TransactionClient = this.db,
  ) {
    if (input.contextProjectId)
      await this.authorization.assertProjectAccess(
        actor,
        tenant,
        input.contextProjectId,
        readRoles,
        {},
        db,
      );
    if (input.documentIds.length && !roleHasPermission(tenant.role, 'document.read'))
      throw new ForbiddenException('Document permission required');
    const documents = await db.document.findMany({
      where: {
        id: { in: input.documentIds },
        tenantId: tenant.tenantId,
        status: 'PROCESSED',
        deletedAt: null,
      },
      orderBy: { id: 'asc' },
    });
    if (documents.length !== new Set(input.documentIds).size)
      throw new ForbiddenException('One or more sources are unavailable');
    for (const document of documents)
      await this.authorization.assertProjectAccess(
        actor,
        tenant,
        document.projectId,
        readRoles,
        {},
        db,
      );
    return documents;
  }

  async collect(actor: ActorContext, tenant: TenantContext, input: ProductBrief) {
    const documents = await this.documents(actor, tenant, input);
    const evidence: SourceReference[] = [];
    const snippets: { id: string; text: string }[] = [];
    if (input.brief) {
      evidence.push({ id: 'brief', kind: 'BRIEF' });
      snippets.push({ id: 'brief', text: input.brief });
    }
    for (const [index, document] of documents.entries()) {
      const id = `doc-${index + 1}`;
      const chunks = await this.db.documentChunk.findMany({
        where: { tenantId: tenant.tenantId, documentId: document.id },
        select: { content: true },
        orderBy: { chunkIndex: 'asc' },
        take: 12,
      });
      const text = chunks
        .map((chunk) => chunk.content)
        .join('\n')
        .slice(0, 6000);
      if (!text.trim())
        throw new UnprocessableEntityException('A selected document has no indexed text');
      evidence.push({
        id,
        kind: 'DOCUMENT',
        entityId: document.id,
        updatedAt: document.updatedAt.toISOString(),
      });
      snippets.push({ id, text });
    }
    if (input.contextProjectId) {
      const context = await this.context.assembleContext(actor, tenant, {
        projectId: input.contextProjectId,
        query: input.brief?.slice(0, 500),
        maxTokenBudget: 700,
        entityTypes: ['project'],
      });
      for (const item of context.items.filter(
        (item) => item.type === 'project' && item.provenance.entityId === input.contextProjectId,
      )) {
        evidence.push({
          id: 'context',
          kind: 'CONTEXT',
          entityId: item.provenance.entityId,
          updatedAt: item.provenance.updatedAt,
        });
        snippets.push({ id: 'context', text: item.content.slice(0, 1500) });
      }
    }
    return { evidence, snippets };
  }
}
