import { Injectable, Logger } from '@nestjs/common';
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

  constructor(config: OpenAIEmbeddingConfig = {}) {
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

  async generateEmbedding(text: string): Promise<number[]> {
    const results = await this.generateEmbeddings([text]);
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
    const maxRetries = options?.maxRetries ?? 3;
    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const batchResult = await this.executeWithRetry(async () => {
        const response = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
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
          const errorBody = await response.text();
          throw new Error(`OpenAI Embeddings API error (${response.status}): ${errorBody}`);
        }

        const data = (await response.json()) as {
          data: Array<{ embedding: number[]; index: number }>;
          usage: { prompt_tokens: number; total_tokens: number };
        };

        const tokensUsed = data.usage?.total_tokens ?? 0;
        this.totalTokens += tokensUsed;
        this.totalRequests++;
        this.lastUsedAt = new Date().toISOString();

        return data.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
      }, maxRetries);

      allEmbeddings.push(...batchResult);
    }

    return allEmbeddings;
  }

  private async executeWithRetry<T>(operation: () => Promise<T>, maxRetries: number): Promise<T> {
    let attempt = 0;
    while (attempt <= maxRetries) {
      try {
        return await operation();
      } catch (err) {
        attempt++;
        this.totalErrors++;
        if (attempt > maxRetries) {
          throw err;
        }
        const delay = Math.min(2000, 100 * Math.pow(2, attempt)) + Math.random() * 100;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    throw new Error('OpenAI embedding request failed after max retries');
  }
}
