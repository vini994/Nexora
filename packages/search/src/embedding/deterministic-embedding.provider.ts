import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { EmbeddingUsageStats } from '@nexora/contracts';
import type { EmbeddingOptions, EmbeddingProvider } from './embedding.interface';

@Injectable()
export class DeterministicEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = 'deterministic';
  private readonly dimensions: number;

  private totalTokens = 0;
  private totalRequests = 0;
  private totalErrors = 0;
  private lastUsedAt?: string;

  constructor(dimensions = 1536) {
    this.dimensions = dimensions;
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
  }

  async generateEmbedding(text: string): Promise<number[]> {
    const results = await this.generateEmbeddings([text]);
    return results[0] ?? this.computeVector(text);
  }

  async generateEmbeddings(texts: string[], options?: EmbeddingOptions): Promise<number[][]> {
    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test')
      throw new Error('Local embeddings require development or test mode');
    if (!texts || texts.length === 0) {
      return [];
    }

    const batchSize = Math.max(1, options?.batchSize ?? 50);
    const maxRetries = options?.maxRetries ?? 3;
    const allEmbeddings: number[][] = [];

    // Process in batches
    for (let i = 0; i < texts.length; i += batchSize) {
      const slice = texts.slice(i, i + batchSize);
      const batchEmbeddings = await this.executeWithRetry(async () => {
        return slice.map((t) => {
          const tokens = Math.max(1, Math.ceil(t.length / 4));
          this.totalTokens += tokens;
          return this.computeVector(t);
        });
      }, maxRetries);

      allEmbeddings.push(...batchEmbeddings);
      this.totalRequests++;
      this.lastUsedAt = new Date().toISOString();
    }

    return allEmbeddings;
  }

  private async executeWithRetry<T>(
    operation: () => Promise<T> | T,
    maxRetries: number,
  ): Promise<T> {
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
        // Exponential backoff with jitter
        const baseDelay = Math.min(1000, 50 * Math.pow(2, attempt));
        const jitter = Math.random() * 50;
        await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
      }
    }
    throw new Error('Embedding execution exceeded retry limit');
  }

  private computeVector(text: string): number[] {
    const hash = createHash('sha256')
      .update(text || '')
      .digest();
    const vector = new Array<number>(this.dimensions);

    let sumSquares = 0;
    for (let i = 0; i < this.dimensions; i++) {
      const byte = hash[i % hash.length] ?? 0;
      const seed = Math.sin(i * 1337.0 + byte);
      vector[i] = seed;
      sumSquares += seed * seed;
    }

    // Normalize to unit length (L2 norm)
    const norm = Math.sqrt(sumSquares) || 1;
    for (let i = 0; i < this.dimensions; i++) {
      vector[i] = Number(((vector[i] ?? 0) / norm).toFixed(6));
    }

    return vector;
  }
}
