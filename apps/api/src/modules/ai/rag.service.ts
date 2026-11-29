import { Inject, Injectable } from '@nestjs/common';
import type {
  ActorContext,
  CitationDto,
  QueryIntent,
  RagResponseDto,
  TenantContext,
} from '@nexora/contracts';
import type { RagQueryRequestDto } from './ai.dto';
import {
  AiProviderRegistry,
  LLM_PROVIDER_TOKEN,
  type LLMProvider,
  RERANKER_PROVIDER_TOKEN,
  type RerankerProvider,
} from '@nexora/intelligence';
import { StructuredLoggerService } from '@nexora/observability';
import { AiUsageService } from './ai-usage.service';
import { ContextService } from './context.service';

export interface RagServiceOptions {
  requestId?: string;
}

@Injectable()
export class RagService {
  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-rag-pipeline',
    level: 'info',
  });

  constructor(
    private readonly contextService: ContextService,
    private readonly aiUsageService: AiUsageService,
    private readonly aiRegistry: AiProviderRegistry,
    @Inject(LLM_PROVIDER_TOKEN)
    private readonly defaultLlm: LLMProvider,
    @Inject(RERANKER_PROVIDER_TOKEN)
    private readonly defaultReranker: RerankerProvider,
  ) {}

  /**
   * Executes the full RAG pipeline:
   * query
   * → intent detection
   * → query rewriting
   * → hybrid retrieval & permission filtering (ContextService)
   * → reranking (RerankerProvider)
   * → context assembly & token budgeting
   * → structured LLM response
   * → usage tracking & budget accounting
   */
  async executeRag(
    actor: ActorContext,
    tenant: TenantContext,
    dto: RagQueryRequestDto,
    options: RagServiceOptions = {},
  ): Promise<RagResponseDto> {
    const startTime = Date.now();

    // 1. Budget enforcement (hard-limit check)
    await this.aiUsageService.checkBudgetLimit(tenant.tenantId);

    // Resolve swappable providers from registry or fallback to injected defaults
    const llm = this.aiRegistry.getLLMProvider() ?? this.defaultLlm;
    const reranker = this.aiRegistry.getRerankerProvider() ?? this.defaultReranker;

    let cumulativeInputTokens = 0;
    let cumulativeOutputTokens = 0;

    // 2. Intent Detection with Fallback
    let intent: QueryIntent = 'GENERAL';
    try {
      const intentResult = await llm.detectIntent(dto.query);
      intent = intentResult.content;
      cumulativeInputTokens += intentResult.usage.inputTokens;
      cumulativeOutputTokens += intentResult.usage.outputTokens;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Intent detection failed on provider ${llm.providerName} (${msg}); falling back to default`,
        'RagService',
      );
      const fallbackResult = await this.defaultLlm.detectIntent(dto.query);
      intent = fallbackResult.content;
      cumulativeInputTokens += fallbackResult.usage.inputTokens;
      cumulativeOutputTokens += fallbackResult.usage.outputTokens;
    }

    // 3. Query Rewriting with Fallback
    let rewrittenQuery = dto.query;
    try {
      const rewriteResult = await llm.rewriteQuery(dto.query, {
        systemPrompt: `User intent is: ${intent}`,
      });
      rewrittenQuery = rewriteResult.content;
      cumulativeInputTokens += rewriteResult.usage.inputTokens;
      cumulativeOutputTokens += rewriteResult.usage.outputTokens;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Query rewriting failed on provider ${llm.providerName} (${msg}); retaining raw query`,
        'RagService',
      );
    }

    // 4. Hybrid Retrieval + Permission Filtering + Token Budgeting (ContextEngine)
    // Permission filtering MUST happen before content is passed to AI
    const tokenBudget = dto.maxTokens ?? 1500;
    const assembled = await this.contextService.assembleContext(actor, tenant, {
      query: rewrittenQuery,
      projectId: dto.projectId,
      maxTokenBudget: tokenBudget,
    });

    // 5. Reranking candidates with Fallback
    let orderedItems = assembled.items;
    if (orderedItems.length > 1) {
      try {
        const candidates = orderedItems.map((item) => ({
          id: item.id,
          content: `${item.title}: ${item.content}`,
          originalScore: item.score ?? 0,
          data: item,
        }));

        const reranked = await reranker.rerank(rewrittenQuery, candidates, 20);
        orderedItems = reranked.map((r) => r.candidate.data as (typeof orderedItems)[0]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Reranking failed on provider ${reranker.providerName} (${msg}); using default score ordering`,
          'RagService',
        );
      }
    }

    // 6. Context Assembly & Prompt Construction
    const contextPrompt = this.buildContextPrompt(rewrittenQuery, intent, orderedItems);
    cumulativeInputTokens += Math.ceil(contextPrompt.length / 4);

    // 7. Structured / Grounded LLM Response with Fallback
    let responseResult;
    try {
      responseResult = await llm.generateText(contextPrompt, {
        temperature: dto.temperature ?? 0.2,
        maxTokens: 1000,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Text generation failed on provider ${llm.providerName} (${msg}); falling back to deterministic LLM`,
        'RagService',
      );
      responseResult = await this.defaultLlm.generateText(contextPrompt, {
        temperature: dto.temperature ?? 0.2,
        maxTokens: 1000,
      });
    }

    cumulativeInputTokens += responseResult.usage.inputTokens;
    cumulativeOutputTokens += responseResult.usage.outputTokens;

    // 8. Citations extraction from retrieved & budgeted context items
    const citations: CitationDto[] = orderedItems.slice(0, 5).map((item) => ({
      entityType: item.type,
      entityId: item.provenance.entityId,
      title: item.title,
      snippet: item.content.slice(0, 200),
      url: item.provenance.url,
    }));

    const totalLatencyMs = Date.now() - startTime;
    const totalTokens = cumulativeInputTokens + cumulativeOutputTokens;

    // 9. AI Usage & Budget Accounting
    await this.aiUsageService.recordUsage({
      tenantId: tenant.tenantId,
      userId: actor.userId,
      requestId: options.requestId,
      provider: llm.providerName,
      model: responseResult.model,
      operation: 'RAG_QUERY',
      inputTokens: cumulativeInputTokens,
      outputTokens: cumulativeOutputTokens,
      latencyMs: totalLatencyMs,
      metadata: {
        intent,
        itemsRetrieved: assembled.items.length,
        truncated: assembled.truncated,
        projectId: dto.projectId,
      },
    });

    this.logger.log(
      `RAG pipeline execution completed for tenant ${tenant.tenantId} user ${actor.userId} intent=${intent} items=${orderedItems.length} tokens=${totalTokens} latency=${totalLatencyMs}ms`,
      'RagService',
    );

    return {
      answer: responseResult.content,
      intent,
      rewrittenQuery,
      citations,
      contextItemsCount: orderedItems.length,
      usage: {
        inputTokens: cumulativeInputTokens,
        outputTokens: cumulativeOutputTokens,
        totalTokens,
        latencyMs: totalLatencyMs,
      },
    };
  }

  private buildContextPrompt(
    query: string,
    intent: string,
    items: Array<{
      type: string;
      title: string;
      content: string;
      provenance: { entityId: string };
    }>,
  ): string {
    const formattedContext = items
      .map(
        (it, idx) =>
          `[Item ${idx + 1}] Type: ${it.type.toUpperCase()} | Title: ${it.title} | ID: ${it.provenance.entityId}\n${it.content}`,
      )
      .join('\n\n---\n\n');

    return `You are Nexora's verified engineering intelligence assistant.
Answer the user request strictly and accurately based ONLY on the verified context items provided below.
If the context does not contain sufficient information, state that clearly without guessing or hallucinating.

INTENT: ${intent}
QUESTION: ${query}

CONTEXT:
${formattedContext.length > 0 ? formattedContext : 'No matching internal project records found.'}

Please synthesize a grounded, professional response with appropriate context references.`;
  }
}
