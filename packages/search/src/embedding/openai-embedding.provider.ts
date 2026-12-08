import { Injectable, Logger } from '@nestjs/common';
import { AiMeterService, textTokenCeiling } from '@nexora/database';
import type { EmbeddingUsageStats } from '@nexora/contracts';
import { DeterministicEmbeddingProvider } from './deterministic-embedding.provider';
import type { EmbeddingOptions, EmbeddingProvider } from './embedding.interface';

export interface OpenAIEmbeddingConfig {
  apiKey?: string;
  model?: string;
  dimensions?: number;
}

@Injectable()
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = 'openai';
  private readonly logger = new Logger(OpenAIEmbeddingProvider.name);
  private readonly fallbackProvider: DeterministicEmbeddingProvider;
  private readonly apiKey?: string;
  private readonly model: string;
  private readonly dimensions: number;

  private totalTokens = 0;
  private totalRequests = 0;
  private totalErrors = 0;
  private lastUsedAt?: string;

  constructor(
    config: OpenAIEmbeddingConfig = {},
    private readonly meter?: AiMeterService,
  ) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'text-embedding-3-small';
    this.dimensions = config.dimensions ?? 1536;
    this.fallbackProvider = new DeterministicEmbeddingProvider(this.dimensions);
  }

  getDimensions(): number {
    return this.dimensions;
  }

  getUsageStats(): EmbeddingUsageStats {
    return {
      provider: this.providerName,
      dimensions: this.dimensions,
      totalTokens: this.totalTokens,
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      lastUsedAt: this.lastUsedAt,
    };
  }

  resetUsageStats(): void {
    this.totalTokens = 0;
    this.totalRequests = 0;
    this.totalErrors = 0;
    this.lastUsedAt = undefined;
    this.fallbackProvider.resetUsageStats();
  }

  async generateEmbedding(text: string, options?: EmbeddingOptions): Promise<number[]> {
    const results = await this.generateEmbeddings([text], options);
    return results[0] ?? this.fallbackProvider.generateEmbedding(text);
  }

  async generateEmbeddings(texts: string[], options?: EmbeddingOptions): Promise<number[][]> {
    if (!texts || texts.length === 0) {
      return [];
    }

    // If no API key configured, safely delegate to deterministic embeddings
    if (!this.apiKey) {
      this.logger.debug(
        'No OPENAI_API_KEY configured; using deterministic embedding provider fallback',
      );
      return this.fallbackProvider.generateEmbeddings(texts, options);
    }

    const batchSize = Math.max(1, options?.batchSize ?? 100);
    const billing = options?.billing;
    if (!billing || !this.meter) throw new Error('Billing context required for paid embeddings');
    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const invoke = async () => {
        const startedAt = Date.now();
        const response = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            input: slice,
            model: this.model,
            dimensions: this.dimensions,
          }),
        });

        if (!response.ok) {
          throw new Error(`OpenAI Embeddings API error (${response.status})`);
        }

        const data = (await response.json()) as {
          data: Array<{ embedding: number[]; index: number }>;
          usage: { prompt_tokens: number; total_tokens: number };
        };

        if (!Number.isSafeInteger(data.usage?.total_tokens) || data.usage.total_tokens < 0)
          throw new Error('Embedding response usage is unavailable');
        return { ...data, latencyMs: Date.now() - startedAt };
      };
      const operation = {
        tenantId: billing.tenantId,
        provider: this.providerName,
        model: this.model,
      };
      this.totalRequests++;
      try {
        const result = await this.meter.run(
          operation,
          textTokenCeiling(...slice),
          0,
          invoke,
          (data) => ({
            ...billing,
            ...operation,
            inputTokens: data.usage.total_tokens,
            outputTokens: 0,
            latencyMs: data.latencyMs,
          }),
        );
        this.totalTokens += result.usage.total_tokens;
        this.lastUsedAt = new Date().toISOString();
        allEmbeddings.push(
          ...result.data.sort((a, b) => a.index - b.index).map((item) => item.embedding),
        );
      } catch (error) {
        this.totalErrors++;
        throw error;
      }
    }

    return allEmbeddings;
  }
}
