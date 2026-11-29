import {
  AiProviderRegistry,
  DeterministicLLMProvider,
  PassthroughRerankerProvider,
  type LLMProvider,
} from '../../packages/intelligence/src';
import { RagQuerySchema, RagResponseDtoSchema } from '../../packages/contracts/src';

describe('RAG Pipeline & AI Provider Abstractions Unit Tests', () => {
  let registry: AiProviderRegistry;
  let deterministicLlm: DeterministicLLMProvider;
  let reranker: PassthroughRerankerProvider;

  beforeEach(() => {
    registry = new AiProviderRegistry();
    deterministicLlm = new DeterministicLLMProvider();
    reranker = new PassthroughRerankerProvider();

    registry.registerLLMProvider(deterministicLlm, true);
    registry.registerRerankerProvider(reranker, true);
  });

  describe('Provider Abstraction & Replaceability', () => {
    it('should register and resolve default LLM and Reranker providers', () => {
      const activeLlm = registry.getLLMProvider();
      expect(activeLlm).toBeDefined();
      expect(activeLlm?.providerName).toBe('deterministic');

      const activeReranker = registry.getRerankerProvider();
      expect(activeReranker).toBeDefined();
      expect(activeReranker?.providerName).toBe('passthrough');
    });

    it('should allow hot-swapping the active LLM provider without affecting contracts', () => {
      const customMockProvider: LLMProvider = {
        providerName: 'custom-mock',
        async generateText(prompt) {
          return {
            content: `Mocked: ${prompt}`,
            rawText: `Mocked: ${prompt}`,
            model: 'mock-v1',
            provider: 'custom-mock',
            usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
            latencyMs: 1,
          };
        },
        async generateStructured(_prompt, _schema) {
          throw new Error('Not implemented');
        },
        async detectIntent() {
          return {
            content: 'GENERAL',
            rawText: 'GENERAL',
            model: 'mock-v1',
            provider: 'custom-mock',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            latencyMs: 1,
          };
        },
        async rewriteQuery(q) {
          return {
            content: q,
            rawText: q,
            model: 'mock-v1',
            provider: 'custom-mock',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            latencyMs: 1,
          };
        },
        async analyzeProjectRisks() {
          return {
            content: [],
            rawText: '[]',
            model: 'mock-v1',
            provider: 'custom-mock',
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            latencyMs: 1,
          };
        },
      };

      registry.registerLLMProvider(customMockProvider, true);
      const switched = registry.getLLMProvider();
      expect(switched?.providerName).toBe('custom-mock');
    });
  });

  describe('Intent Detection', () => {
    it('should accurately detect risk analysis intent', async () => {
      const res = await deterministicLlm.detectIntent(
        'Are there any critical blockers or risks in Sprint 4?',
      );
      expect(res.content).toBe('RISK_ANALYSIS');
    });

    it('should accurately detect task lookup intent', async () => {
      const res = await deterministicLlm.detectIntent('Show me tasks assigned to Alice');
      expect(res.content).toBe('TASK_LOOKUP');
    });

    it('should accurately detect project status intent', async () => {
      const res = await deterministicLlm.detectIntent(
        'What is the current health and status of the project?',
      );
      expect(res.content).toBe('PROJECT_STATUS');
    });

    it('should accurately detect meeting summary intent', async () => {
      const res = await deterministicLlm.detectIntent(
        'Give me the standup notes and transcript from yesterday',
      );
      expect(res.content).toBe('MEETING_SUMMARY');
    });
  });

  describe('Query Rewriting', () => {
    it('should expand search queries for retrieval', async () => {
      const res = await deterministicLlm.rewriteQuery('overdue bugs', {
        systemPrompt: 'User intent is: TASK_LOOKUP',
      });
      expect(res.content).toBeDefined();
      expect(res.content.length).toBeGreaterThan(0);
      expect(res.usage.totalTokens).toBeGreaterThan(0);
    });
  });

  describe('Reranking', () => {
    it('should sort candidate documents deterministically by score', async () => {
      const candidates = [
        { id: 'item-1', content: 'Low relevance document', originalScore: 0.2 },
        { id: 'item-2', content: 'Highly relevant architecture decision', originalScore: 0.95 },
        { id: 'item-3', content: 'Medium relevance task update', originalScore: 0.6 },
      ];

      const ranked = await reranker.rerank('architecture decision', candidates, 2);
      expect(ranked).toHaveLength(2);
      expect(ranked[0]?.id).toBe('item-2');
      expect(ranked[1]?.id).toBe('item-3');
    });
  });

  describe('RAG Schemas & Grounding', () => {
    it('should validate valid RagQueryDto against schema', () => {
      const validQuery = {
        query: 'What tasks are blocked?',
        projectId: 'c6e34b6f-dbb6-4710-abbc-38beac8cba03',
        maxTokens: 2000,
        temperature: 0.1,
      };
      const parsed = RagQuerySchema.parse(validQuery);
      expect(parsed.query).toBe(validQuery.query);
      expect(parsed.maxTokens).toBe(2000);
    });

    it('should validate structured RagResponseDto schema', () => {
      const sampleResponse = {
        answer: 'Based on verified records, 2 tasks are currently blocked by database migration.',
        intent: 'TASK_LOOKUP',
        rewrittenQuery: 'blocked database migration tasks',
        citations: [
          {
            entityType: 'task',
            entityId: 't-101',
            title: 'Migrate DB to PostgreSQL 16',
            snippet: 'Task is blocked awaiting staging cluster upgrade.',
          },
        ],
        contextItemsCount: 1,
        usage: {
          inputTokens: 250,
          outputTokens: 60,
          totalTokens: 310,
          latencyMs: 42,
        },
      };

      const parsed = RagResponseDtoSchema.parse(sampleResponse);
      expect(parsed.citations).toHaveLength(1);
      expect(parsed.usage.totalTokens).toBe(310);
    });
  });
});
