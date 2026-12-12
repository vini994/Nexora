import { HttpException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type {
  DependencyCheck,
  SearchEntityType,
  SearchMode,
  SearchQueryInput,
  SearchResponse,
  SearchResultItem,
} from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { EMBEDDING_PROVIDER_TOKEN, type EmbeddingProvider } from '../embedding/embedding.interface';
import { reciprocalRankFusion } from '../fusion/rank-fusion';
import { RERANK_PROVIDER_TOKEN, type RerankProvider } from '../rerank/rerank.interface';
import type { SearchProvider, SearchSecurityContext } from '../search.interface';

const VALID_PROJECT_STATUSES = new Set(['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']);
const VALID_TASK_STATUSES = new Set([
  'BACKLOG',
  'TODO',
  'IN_PROGRESS',
  'BLOCKED',
  'IN_REVIEW',
  'DONE',
  'CANCELLED',
]);
const VALID_DOCUMENT_STATUSES = new Set([
  'UPLOADING',
  'UPLOADED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
]);
const VALID_MEETING_STATUSES = new Set([
  'SCHEDULED',
  'IN_PROGRESS',
  'COMPLETED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'CANCELLED',
]);
const VALID_DECISION_STATUSES = new Set(['PROPOSED', 'ACCEPTED', 'SUPERSEDED', 'REJECTED']);

@Injectable()
export class PostgresSearchProvider implements SearchProvider {
  private readonly rrfK: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: StructuredLoggerService,
    @Inject(EMBEDDING_PROVIDER_TOKEN)
    private readonly embeddingProvider: EmbeddingProvider,
    @Inject(RERANK_PROVIDER_TOKEN)
    private readonly rerankProvider: RerankProvider,
    @Inject(APP_ENV_TOKEN) env: AppEnv,
  ) {
    this.rrfK = env.HYBRID_SEARCH_RRF_K ?? 60;
  }

  async search(query: SearchQueryInput, context: SearchSecurityContext): Promise<SearchResponse> {
    const startTime = performance.now();
    const mode: SearchMode = query.mode ?? 'hybrid';
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = Math.max(0, query.offset ?? 0);
    const searchQuery = (query.query ?? '').trim();

    // 1. Permission pre-filtering: determine permitted entity types
    const permittedTypes = this.determinePermittedEntityTypes(context, query.entityType);

    if (permittedTypes.length === 0) {
      return {
        items: [],
        total: 0,
        mode,
        hasMore: false,
        nextCursor: null,
        tookMs: Math.round(performance.now() - startTime),
      };
    }

    let finalResults: SearchResultItem[] = [];

    if (mode === 'keyword') {
      finalResults = await this.executeKeywordSearch(
        searchQuery,
        permittedTypes,
        query,
        context,
        limit + offset + 20,
      );
    } else if (mode === 'vector') {
      if (!searchQuery) {
        finalResults = [];
      } else {
        finalResults = await this.executeVectorSearch(
          searchQuery,
          permittedTypes,
          query,
          context,
          limit + offset + 20,
        );
      }
    } else {
      // Hybrid search: parallel execution of keyword and vector
      const [keywordMatches, vectorMatches] = await Promise.all([
        this.executeKeywordSearch(searchQuery, permittedTypes, query, context, limit + offset + 30),
        searchQuery && permittedTypes.includes('DOCUMENT')
          ? this.executeVectorSearch(
              searchQuery,
              permittedTypes,
              query,
              context,
              limit + offset + 30,
            ).catch((error: unknown) => {
              if (error instanceof HttpException && error.getStatus() === 403) return [];
              throw error;
            })
          : Promise.resolve([]),
      ]);

      const fused = reciprocalRankFusion(keywordMatches, vectorMatches, {
        k: this.rrfK,
        keywordWeight: 0.5,
        vectorWeight: 0.5,
      });

      finalResults = await this.rerankProvider.rerank(fused, searchQuery);
    }

    const total = finalResults.length;
    const paginatedItems = finalResults.slice(offset, offset + limit);
    const hasMore = offset + limit < total;
    const nextCursor = hasMore ? String(offset + limit) : null;

    this.logger.log(
      `Search executed (${mode}): found ${total} items, returned ${paginatedItems.length}`,
      PostgresSearchProvider.name,
    );

    return {
      items: paginatedItems,
      total,
      mode,
      nextCursor,
      hasMore,
      tookMs: Math.round(performance.now() - startTime),
    };
  }

  async checkHealth(): Promise<DependencyCheck> {
    const start = performance.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'up',
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return {
        status: 'down',
        message: err instanceof Error ? err.message : 'Postgres search health check failed',
        latencyMs: Math.round(performance.now() - start),
      };
    }
  }

  /**
   * Determine allowed entity types based on caller's explicit permissions.
   */
  private determinePermittedEntityTypes(
    context: SearchSecurityContext,
    requestedType?: SearchEntityType | 'ALL',
  ): SearchEntityType[] {
    const permitted: SearchEntityType[] = [];
    const perms = new Set(context.permissions);
    const isSuper = Boolean(context.isSuperAdminOrOwner);

    if (isSuper || perms.has('project.read')) permitted.push('PROJECT');
    if (isSuper || perms.has('task.read')) permitted.push('TASK');
    if (isSuper || perms.has('meeting.read')) permitted.push('ACTION_ITEM');
    if (isSuper || perms.has('document.read')) permitted.push('DOCUMENT');
    if (isSuper || perms.has('meeting.read')) permitted.push('MEETING');
    if (isSuper || perms.has('comment.read')) permitted.push('COMMENT');
    if (isSuper || perms.has('project.read') || perms.has('meeting.read'))
      permitted.push('DECISION');
    if (isSuper || perms.has('audit.read') || perms.has('integration.manage')) {
      permitted.push('INTEGRATION_ACTIVITY');
    }

    if (!requestedType || requestedType === 'ALL') {
      return permitted;
    }

    return permitted.includes(requestedType) ? [requestedType] : [];
  }

  /**
   * Keyword Search across all permitted domain tables.
   */
  private async executeKeywordSearch(
    queryText: string,
    permittedTypes: SearchEntityType[],
    query: SearchQueryInput,
    context: SearchSecurityContext,
    fetchLimit: number,
  ): Promise<SearchResultItem[]> {
    const results: SearchResultItem[] = [];
    const isWildcard = !queryText || queryText.length === 0;

    const allowedProjectIds = context.allowedProjectIds ?? [];
    const isSuper = Boolean(context.isSuperAdminOrOwner);

    // Build project constraint: user can access items in allowedProjectIds (or all if superadmin)
    const hasProjectConstraint = !isSuper;
    const projectScope = {
      tenantId: context.tenantId,
      deletedAt: null,
      ...(query.projectId
        ? { id: query.projectId }
        : hasProjectConstraint
          ? { id: { in: allowedProjectIds } }
          : {}),
    };
    const meetingScope = {
      tenantId: context.tenantId,
      deletedAt: null,
      OR: [{ project: projectScope }, ...(!query.projectId ? [{ projectId: null }] : [])],
    };

    // 1. Projects
    if (
      permittedTypes.includes('PROJECT') &&
      (!query.status || VALID_PROJECT_STATUSES.has(query.status))
    ) {
      const projects = await this.prisma.project.findMany({
        where: {
          tenantId: context.tenantId,
          deletedAt: null,
          ...(hasProjectConstraint ? { id: { in: allowedProjectIds } } : {}),
          ...(query.projectId ? { id: query.projectId } : {}),
          ...(query.status ? { status: query.status as Prisma.EnumProjectStatusFilter } : {}),
          ...(query.authorId ? { ownerId: query.authorId } : {}),
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { name: { contains: queryText, mode: 'insensitive' } },
                  { description: { contains: queryText, mode: 'insensitive' } },
                  { slug: { contains: queryText, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        take: fetchLimit,
        orderBy: { updatedAt: 'desc' },
      });

      projects.forEach((p) => {
        const score = this.calculateKeywordScore(queryText, p.name, p.description ?? '');
        results.push({
          id: p.id,
          entityType: 'PROJECT',
          title: p.name,
          content: p.description ?? '',
          snippet: p.description ? p.description.slice(0, 200) : undefined,
          projectId: p.id,
          projectName: p.name,
          authorId: p.ownerId,
          status: p.status,
          score,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        });
      });
    }

    // 2. Tasks & Action Items
    if (
      permittedTypes.includes('TASK') &&
      (!query.status || VALID_TASK_STATUSES.has(query.status))
    ) {
      const tasks = await this.prisma.task.findMany({
        where: {
          tenantId: context.tenantId,
          deletedAt: null,
          ...(hasProjectConstraint ? { projectId: { in: allowedProjectIds } } : {}),
          ...(query.projectId ? { projectId: query.projectId } : {}),
          ...(query.status ? { status: query.status as Prisma.EnumTaskStatusFilter } : {}),
          ...(query.authorId ? { createdBy: query.authorId } : {}),
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { title: { contains: queryText, mode: 'insensitive' } },
                  { description: { contains: queryText, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: { project: { select: { name: true } } },
        take: fetchLimit,
        orderBy: { updatedAt: 'desc' },
      });

      tasks.forEach((t) => {
        const score = this.calculateKeywordScore(queryText, t.title, t.description ?? '');
        results.push({
          id: t.id,
          entityType: 'TASK',
          title: t.title,
          content: t.description ?? '',
          snippet: t.description ? t.description.slice(0, 200) : undefined,
          projectId: t.projectId,
          projectName: t.project?.name,
          authorId: t.createdBy,
          status: t.status,
          score,
          createdAt: t.createdAt.toISOString(),
          updatedAt: t.updatedAt.toISOString(),
        });
      });
    }

    // 3. Comments
    if (permittedTypes.includes('COMMENT') && !query.status) {
      const comments = await this.prisma.comment.findMany({
        where: {
          tenantId: context.tenantId,
          deletedAt: null,
          ...(query.authorId ? { authorId: query.authorId } : {}),
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard ? { content: { contains: queryText, mode: 'insensitive' } } : {}),
        },
        include: { author: { select: { name: true } } },
        take: fetchLimit,
        orderBy: { createdAt: 'desc' },
      });

      const ids = (type: string) =>
        comments.filter((c) => c.entityType === type).map((c) => c.entityId);
      const project = {
        tenantId: context.tenantId,
        deletedAt: null,
        ...(query.projectId
          ? { id: query.projectId }
          : hasProjectConstraint
            ? { id: { in: allowedProjectIds } }
            : {}),
      };
      const common = { tenantId: context.tenantId, deletedAt: null };
      const [projects, tasks, meetings, documents] = await Promise.all([
        this.prisma.project.findMany({
          where: { AND: [project, { id: { in: ids('PROJECT') } }] },
          select: { id: true },
        }),
        this.prisma.task.findMany({
          where: { ...common, id: { in: ids('TASK') }, project },
          select: { id: true },
        }),
        this.prisma.meeting.findMany({
          where: {
            ...common,
            id: { in: ids('MEETING') },
            OR: [{ project }, ...(!query.projectId ? [{ projectId: null }] : [])],
          },
          select: { id: true },
        }),
        this.prisma.document.findMany({
          where: { ...common, id: { in: ids('DOCUMENT') }, project },
          select: { id: true },
        }),
      ]);
      const types = new Set(
        isSuper
          ? ['PROJECT', 'TASK', 'MEETING', 'DOCUMENT']
          : (['PROJECT', 'TASK', 'MEETING', 'DOCUMENT'] as const).filter((type) =>
              context.permissions.includes(type.toLowerCase() + '.read'),
            ),
      );
      const visible = new Set([
        ...(types.has('PROJECT') ? projects.map((p) => 'PROJECT' + p.id) : []),
        ...(types.has('TASK') ? tasks.map((t) => 'TASK' + t.id) : []),
        ...(types.has('MEETING') ? meetings.map((m) => 'MEETING' + m.id) : []),
        ...(types.has('DOCUMENT') ? documents.map((d) => 'DOCUMENT' + d.id) : []),
      ]);
      comments.forEach((c) => {
        if (!visible.has(c.entityType + c.entityId)) return;
        const score = this.calculateKeywordScore(queryText, '', c.content);
        results.push({
          id: c.id,
          entityType: 'COMMENT',
          title: `Comment on ${c.entityType.toLowerCase()}`,
          content: c.content,
          snippet: c.content.slice(0, 200),
          authorId: c.authorId,
          authorName: c.author.name,
          score,
          createdAt: c.createdAt.toISOString(),
          updatedAt: c.updatedAt.toISOString(),
          metadata: {
            targetEntityType: c.entityType,
            targetEntityId: c.entityId,
          },
        });
      });
    }

    // 4. Documents & Document Chunks (Keyword matching)
    if (
      permittedTypes.includes('DOCUMENT') &&
      (!query.status || VALID_DOCUMENT_STATUSES.has(query.status))
    ) {
      const documents = await this.prisma.document.findMany({
        where: {
          tenantId: context.tenantId,
          deletedAt: null,
          ...(hasProjectConstraint ? { projectId: { in: allowedProjectIds } } : {}),
          ...(query.projectId ? { projectId: query.projectId } : {}),
          ...(query.status ? { status: query.status as Prisma.EnumDocumentStatusFilter } : {}),
          ...(query.authorId ? { uploadedBy: query.authorId } : {}),
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { name: { contains: queryText, mode: 'insensitive' } },
                  { chunks: { some: { content: { contains: queryText, mode: 'insensitive' } } } },
                ],
              }
            : {}),
        },
        include: {
          project: { select: { name: true } },
          chunks: {
            where: !isWildcard
              ? { content: { contains: queryText, mode: 'insensitive' } }
              : undefined,
            take: 1,
          },
        },
        take: fetchLimit,
        orderBy: { updatedAt: 'desc' },
      });

      documents.forEach((d) => {
        const matchingChunk = d.chunks[0];
        const contentSnippet = matchingChunk?.content ?? `Document ${d.name} (${d.mimeType})`;
        const score = this.calculateKeywordScore(queryText, d.name, matchingChunk?.content ?? '');

        results.push({
          id: d.id,
          entityType: 'DOCUMENT',
          title: d.name,
          content: contentSnippet,
          snippet: contentSnippet.slice(0, 200),
          projectId: d.projectId,
          projectName: d.project.name,
          authorId: d.uploadedBy,
          status: d.status,
          score,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
          metadata: {
            mimeType: d.mimeType,
            sizeBytes: Number(d.sizeBytes),
          },
        });
      });
    }

    // 5. Meetings
    if (
      permittedTypes.includes('MEETING') &&
      (!query.status || VALID_MEETING_STATUSES.has(query.status))
    ) {
      const meetings = await this.prisma.meeting.findMany({
        where: {
          AND: [meetingScope],
          ...(query.status ? { status: query.status as Prisma.EnumMeetingStatusFilter } : {}),
          ...(query.authorId ? { createdBy: query.authorId } : {}),
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { title: { contains: queryText, mode: 'insensitive' } },
                  { description: { contains: queryText, mode: 'insensitive' } },
                  { transcript: { rawText: { contains: queryText, mode: 'insensitive' } } },
                ],
              }
            : {}),
        },
        include: {
          project: { select: { name: true } },
          transcript: { select: { rawText: true } },
        },
        take: fetchLimit,
        orderBy: { createdAt: 'desc' },
      });

      meetings.forEach((m) => {
        const transcriptText = m.transcript?.rawText ?? '';
        const combinedContent = m.description
          ? `${m.description}\n\n${transcriptText}`
          : transcriptText;
        const score = this.calculateKeywordScore(queryText, m.title, combinedContent);
        const snippet = m.description
          ? m.description.slice(0, 200)
          : transcriptText.slice(0, 200) || undefined;
        results.push({
          id: m.id,
          entityType: 'MEETING',
          title: m.title,
          content: combinedContent,
          snippet,
          projectId: m.projectId,
          projectName: m.project?.name,
          authorId: m.createdBy,
          status: m.status,
          score,
          createdAt: m.createdAt.toISOString(),
          updatedAt: m.updatedAt.toISOString(),
        });
      });
    }

    // 6. Decisions & Meeting Decisions
    if (
      permittedTypes.includes('DECISION') &&
      (!query.status || VALID_DECISION_STATUSES.has(query.status))
    ) {
      const [decisions, meetingDecisions] = await Promise.all([
        isSuper || context.permissions.includes('project.read')
          ? this.prisma.decision.findMany({
              where: {
                tenantId: context.tenantId,
                deletedAt: null,
                AND: [
                  {
                    OR: [
                      { project: projectScope },
                      ...(!query.projectId ? [{ projectId: null }] : []),
                    ],
                  },
                ],
                ...(query.status
                  ? { status: query.status as Prisma.EnumDecisionStatusFilter }
                  : {}),
                ...(query.authorId ? { createdBy: query.authorId } : {}),
                ...(query.startDate ? { createdAt: { gte: new Date(query.startDate) } } : {}),
                ...(query.endDate ? { createdAt: { lte: new Date(query.endDate) } } : {}),
                ...(!isWildcard
                  ? {
                      OR: [
                        { title: { contains: queryText, mode: 'insensitive' } },
                        { description: { contains: queryText, mode: 'insensitive' } },
                      ],
                    }
                  : {}),
              },
              include: { project: { select: { name: true } } },
              take: fetchLimit,
              orderBy: { createdAt: 'desc' },
            })
          : [],
        !query.status && (isSuper || context.permissions.includes('meeting.read'))
          ? this.prisma.meetingDecision.findMany({
              where: {
                tenantId: context.tenantId,
                meeting: meetingScope,
                ...(!isWildcard
                  ? {
                      OR: [
                        { title: { contains: queryText, mode: 'insensitive' } },
                        { description: { contains: queryText, mode: 'insensitive' } },
                      ],
                    }
                  : {}),
              },
              include: { meeting: { select: { title: true, projectId: true } } },
              take: fetchLimit,
              orderBy: { createdAt: 'desc' },
            })
          : [],
      ]);

      decisions.forEach((dec) => {
        const score = this.calculateKeywordScore(queryText, dec.title, dec.description);
        results.push({
          id: dec.id,
          entityType: 'DECISION',
          title: dec.title,
          content: dec.description,
          snippet: dec.description.slice(0, 200),
          projectId: dec.projectId,
          projectName: dec.project?.name,
          authorId: dec.createdBy,
          status: dec.status,
          score,
          createdAt: dec.createdAt.toISOString(),
          updatedAt: dec.updatedAt.toISOString(),
        });
      });

      meetingDecisions.forEach((mDec) => {
        const score = this.calculateKeywordScore(queryText, mDec.title, mDec.description ?? '');
        results.push({
          id: mDec.id,
          entityType: 'DECISION',
          title: mDec.title,
          content: mDec.description ?? `Meeting decision: ${mDec.title}`,
          snippet: mDec.description ? mDec.description.slice(0, 200) : undefined,
          projectId: mDec.meeting?.projectId,
          projectName: mDec.meeting?.title,
          score,
          createdAt: mDec.createdAt.toISOString(),
          updatedAt: mDec.updatedAt.toISOString(),
          metadata: {
            meetingId: mDec.meetingId,
            context: mDec.context,
            confidence: mDec.confidence,
          },
        });
      });
    }

    // 7. Meeting Action Items
    if (
      permittedTypes.includes('ACTION_ITEM') &&
      (!query.status || ['PENDING', 'CONVERTED', 'DISMISSED'].includes(query.status))
    ) {
      const meetingActionItems = await this.prisma.meetingActionItem.findMany({
        where: {
          tenantId: context.tenantId,
          meeting: meetingScope,
          ...(query.status ? { status: query.status as Prisma.EnumActionItemStatusFilter } : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { title: { contains: queryText, mode: 'insensitive' } },
                  { description: { contains: queryText, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: { meeting: { select: { title: true, projectId: true } } },
        take: fetchLimit,
        orderBy: { createdAt: 'desc' },
      });

      meetingActionItems.forEach((act) => {
        const score = this.calculateKeywordScore(queryText, act.title, act.description ?? '');
        results.push({
          id: act.id,
          entityType: 'ACTION_ITEM',
          title: act.title,
          content: act.description ?? `Meeting action item: ${act.title}`,
          snippet: act.description ? act.description.slice(0, 200) : undefined,
          projectId: act.meeting?.projectId,
          projectName: act.meeting?.title,
          status: act.status,
          score,
          createdAt: act.createdAt.toISOString(),
          updatedAt: act.updatedAt.toISOString(),
          metadata: {
            meetingId: act.meetingId,
            ownerName: act.ownerName,
            taskId: act.taskId,
          },
        });
      });
    }

    // 7. Integration Activity
    if (permittedTypes.includes('INTEGRATION_ACTIVITY') && !query.status) {
      const activities = await this.prisma.activity.findMany({
        where: {
          tenantId: context.tenantId,
          actorType: 'INTEGRATION',
          ...(query.startDate || query.endDate
            ? {
                createdAt: {
                  gte: query.startDate ? new Date(query.startDate) : undefined,
                  lte: query.endDate ? new Date(query.endDate) : undefined,
                },
              }
            : {}),
          ...(!isWildcard
            ? {
                OR: [
                  { action: { contains: queryText, mode: 'insensitive' } },
                  { entityType: { contains: queryText, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        take: fetchLimit,
        orderBy: { createdAt: 'desc' },
      });

      activities.forEach((act) => {
        const score = this.calculateKeywordScore(
          queryText,
          act.action,
          JSON.stringify(act.metadata ?? {}),
        );
        results.push({
          id: act.id,
          entityType: 'INTEGRATION_ACTIVITY',
          title: `Integration event: ${act.action}`,
          content: `${act.action} on ${act.entityType} (${act.entityId})`,
          snippet: JSON.stringify(act.metadata ?? {}).slice(0, 180),
          authorId: act.actorId,
          score,
          createdAt: act.createdAt.toISOString(),
          metadata: {
            actorType: act.actorType,
            entityType: act.entityType,
            entityId: act.entityId,
          },
        });
      });
    }

    // Sort by keyword score descending
    results.sort((a, b) => b.score - a.score);
    return results;
  }

  /**
   * Vector Retrieval using pgvector cosine similarity.
   */
  private async executeVectorSearch(
    queryText: string,
    permittedTypes: SearchEntityType[],
    query: SearchQueryInput,
    context: SearchSecurityContext,
    fetchLimit: number,
  ): Promise<SearchResultItem[]> {
    if (
      !queryText ||
      !permittedTypes.includes('DOCUMENT') ||
      (query.status && !VALID_DOCUMENT_STATUSES.has(query.status))
    )
      return [];

    // Generate query embedding vector
    const queryVector = await this.embeddingProvider.generateEmbedding(queryText, {
      billing: { tenantId: context.tenantId, operation: 'SEARCH_EMBEDDING' },
    });
    const vectorString = `[${queryVector.join(',')}]`;

    const isSuper = Boolean(context.isSuperAdminOrOwner);
    const allowedProjects = context.allowedProjectIds ?? [];

    // Query pgvector for most similar document chunks
    type RawVectorRow = {
      chunk_id: string;
      document_id: string;
      chunk_index: number;
      content: string;
      similarity: number;
      document_name: string;
      project_id: string;
      uploaded_by: string;
      created_at: Date;
    };

    let rows: RawVectorRow[] = [];

    try {
      // The scalar subquery is an InitPlan. A generic prepared plan would otherwise
      // convert the text vector for every candidate, and similarity could repeat the distance.
      rows = await this.prisma.$queryRaw<RawVectorRow[]>`
        WITH nearest AS MATERIALIZED (
        SELECT
          dc.id AS chunk_id, dc.document_id, dc.chunk_index, dc.content,
          (dc.embedding_vector <=> (SELECT ${vectorString}::vector)) AS distance,
          d.name AS document_name, d.project_id, d.uploaded_by, dc.created_at
        FROM document_chunks dc
        JOIN documents d ON dc.document_id = d.id AND dc.tenant_id = d.tenant_id
        JOIN projects p ON p.id = d.project_id AND p.tenant_id = d.tenant_id AND p.deleted_at IS NULL
        WHERE dc.tenant_id = ${context.tenantId}::uuid
          AND d.deleted_at IS NULL
          AND dc.embedding_vector IS NOT NULL
          ${isSuper ? Prisma.empty : Prisma.sql`AND d.project_id = ANY(${allowedProjects}::uuid[])`}
          ${query.projectId ? Prisma.sql`AND d.project_id = ${query.projectId}::uuid` : Prisma.empty}
          ${query.status ? Prisma.sql`AND d.status::text = ${query.status}` : Prisma.empty}
          ${query.authorId ? Prisma.sql`AND d.uploaded_by = ${query.authorId}::uuid` : Prisma.empty}
          ${query.startDate ? Prisma.sql`AND d.created_at >= ${new Date(query.startDate)}` : Prisma.empty}
          ${query.endDate ? Prisma.sql`AND d.created_at <= ${new Date(query.endDate)}` : Prisma.empty}
        ORDER BY distance
        LIMIT ${fetchLimit}
        )
        SELECT nearest.*, 1 - distance AS similarity FROM nearest ORDER BY distance
      `;
    } catch (err) {
      this.logger.warn(
        `Vector query failed or vector extension not configured (${err instanceof Error ? err.message : String(err)}); falling back to empty vector results`,
        PostgresSearchProvider.name,
      );
      return [];
    }

    return rows.map((row) => {
      const sim = Number(row.similarity ?? 0);
      const score = Number(Math.max(0, Math.min(1, isNaN(sim) ? 0 : sim)).toFixed(4));
      return {
        id: row.document_id,
        entityType: 'DOCUMENT',
        title: row.document_name,
        content: row.content,
        snippet: row.content.slice(0, 200),
        projectId: row.project_id,
        authorId: row.uploaded_by,
        score,
        vectorScore: score,
        createdAt: row.created_at.toISOString(),
        metadata: {
          chunkId: row.chunk_id,
          chunkIndex: row.chunk_index,
        },
      };
    });
  }

  private calculateKeywordScore(query: string, title: string, content: string): number {
    if (!query) return 1.0;

    const q = query.toLowerCase();
    const t = title.toLowerCase();
    const c = content.toLowerCase();

    let score = 0.1;

    // Exact title match: maximum priority
    if (t === q) {
      score += 0.9;
    } else if (t.includes(q)) {
      score += 0.6;
    }

    // Words in title
    const words = q.split(/\s+/).filter(Boolean);
    const titleMatches = words.filter((w) => t.includes(w)).length;
    score += (titleMatches / Math.max(1, words.length)) * 0.3;

    // Words in content
    const contentMatches = words.filter((w) => c.includes(w)).length;
    score += (contentMatches / Math.max(1, words.length)) * 0.2;

    return Number(Math.min(1.0, score).toFixed(4));
  }
}
