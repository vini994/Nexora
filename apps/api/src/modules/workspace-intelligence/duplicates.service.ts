import { redactSensitiveText } from '@nexora/common';
import { createHash } from 'node:crypto';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';
import type { ActorContext, TenantContext } from '@nexora/contracts';
import { BackgroundJobsService, PrismaService, type JobClaim } from '@nexora/database';
import { EMBEDDING_PROVIDER_TOKEN, type EmbeddingProvider } from '@nexora/search';
import { AiUsageService } from '../ai/ai-usage.service';
import { SearchService } from '../search/search.service';

export interface DuplicateItem {
  type: 'TASK' | 'REQUIREMENT' | 'ACTION_ITEM';
  id: string;
  title: string;
  description?: string | null;
  ownerId?: string | null;
}

const tokens = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
const cosine = (a: number[], b: number[]) => {
  const dot = a.reduce((total, value, i) => total + value * (b[i] ?? 0), 0);
  return Math.max(0, dot / (Math.hypot(...a) * Math.hypot(...b) || 1));
};

@Injectable()
export class DuplicatesService {
  constructor(
    private readonly search: SearchService,
    private readonly db: PrismaService,
    private readonly usage: AiUsageService,
    private readonly jobs: BackgroundJobsService,
    @Inject(APP_ENV_TOKEN) private readonly env: AppEnv,
    @Inject(EMBEDDING_PROVIDER_TOKEN) private readonly embeddings: EmbeddingProvider,
  ) {}

  async compare(
    job: JobClaim,
    actor: ActorContext,
    tenant: TenantContext,
    projectId: string,
    items: DuplicateItem[],
  ) {
    const sample = items.slice(0, 64);
    if (sample.length < 2) return [];
    const texts = sample.map((item) =>
      redactSensitiveText(`${item.title} ${item.description ?? ''}`).slice(0, 400),
    );
    let vectors: number[][] = [];
    const paid = this.env.EMBEDDING_PROVIDER === 'openai' && Boolean(this.env.EMBEDDING_API_KEY);
    const local = this.env.NODE_ENV === 'development' || this.env.NODE_ENV === 'test';
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([this.env.EMBEDDING_MODEL, texts]))
      .digest('hex');
    if (paid) {
      const stored = await this.db.workspaceSignal.findFirst({
        where: {
          tenantId: tenant.tenantId,
          projectId,
          key: 'duplicate-embedding-cache',
          occurredAt: { gte: new Date(Date.now() - 86400000 * 7) },
        },
      });
      const memo = stored?.details as { fingerprint?: string; vectors?: number[][] } | undefined;
      if (memo?.fingerprint === fingerprint) vectors = memo.vectors ?? [];
    }
    // Meter provider calls on the hourly sweep only. Event bursts stay lexical.
    if (!vectors.length && ((local && !paid) || (paid && job.key.includes(':hour:')))) {
      try {
        if (paid) {
          await this.usage.checkBudgetLimit(tenant.tenantId);
          if (!(await this.jobs.requireReconciliationOnLoss(job))) return [];
        }
        vectors = await this.embeddings.generateEmbeddings(texts, {
          batchSize: 64,
          billing: {
            tenantId: tenant.tenantId,
            userId: actor.userId,
            requestId: job.id,
            operation: 'WORKSPACE_DUPLICATE_EMBEDDINGS',
          },
        });
      } catch (error) {
        if (!(error instanceof HttpException && error.getStatus() === 403)) throw error;
      }
      if (paid && vectors.length === sample.length) {
        await this.jobs.fenced(job, async (tx) => {
          const details = { fingerprint, vectors };
          await tx.workspaceSignal.upsert({
            where: { projectId_key: { projectId, key: 'duplicate-embedding-cache' } },
            create: {
              projectId,
              tenantId: tenant.tenantId,
              key: 'duplicate-embedding-cache',
              entityType: 'CACHE',
              entityId: projectId,
              occurredAt: new Date(),
              details,
            },
            update: { occurredAt: new Date(), details },
          });
          return true;
        });
      }
    }
    const lexicalRanks = new Set<string>();
    for (const item of sample.filter((row) => row.type === 'TASK').slice(0, 8)) {
      const matches = await this.search.search(actor, tenant, {
        query: item.title,
        mode: 'hybrid',
        entityType: 'TASK',
        projectId,
        limit: 6,
        offset: 0,
      });
      for (const match of matches.items)
        if (match.projectId === projectId && match.id !== item.id)
          lexicalRanks.add([item.id, match.id].sort().join('/'));
    }
    const sets = texts.map(tokens);
    const suggestions = [];
    for (const [left, a] of sample.entries())
      for (let right = left + 1; right < sample.length; right++) {
        const b = sample[right]!;
        const words = [...sets[left]!].filter((word) => sets[right]!.has(word));
        const lexical = words.length / (sets[left]!.size + sets[right]!.size - words.length || 1);
        const leftVector = vectors[left];
        const rightVector = vectors[right];
        const semantic = leftVector && rightVector ? cosine(leftVector, rightVector) : null;
        const sameOwner = Boolean(a.ownerId && a.ownerId === b.ownerId);
        const hybridHit = lexicalRanks.has([a.id, b.id].sort().join('/'));
        const exact = a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
        const score = exact
          ? 1
          : Math.min(
              1,
              (semantic === null ? lexical : 0.7 * lexical + 0.3 * semantic) +
                (hybridHit ? 0.1 : 0) +
                (sameOwner ? 0.04 : 0),
            );
        if (!exact && (score < 0.64 || words.length < 2)) continue;
        const endpoints = [
          { type: a.type, id: a.id, title: a.title },
          { type: b.type, id: b.id, title: b.title },
        ];
        const key = endpoints
          .map((item) => `${item.type}:${item.id}`)
          .sort()
          .join('/');
        suggestions.push({
          key,
          endpoints,
          explanation: {
            score,
            lexical,
            semantic,
            sharedTerms: words.slice(0, 12),
            sameOwner,
            hybridHit,
            projectId,
          },
        });
      }
    return suggestions.sort((a, b) => b.explanation.score - a.explanation.score).slice(0, 40);
  }
}
