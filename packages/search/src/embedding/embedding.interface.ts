import type { EmbeddingUsageStats } from '@nexora/contracts';

export const EMBEDDING_PROVIDER_TOKEN = Symbol('EMBEDDING_PROVIDER_TOKEN');

export interface EmbeddingOptions {
  batchSize?: number;
  maxRetries?: number;
  billing?: { tenantId: string; operation: string; userId?: string; requestId?: string };
}

export interface EmbeddingProvider {
  /**
   * Generate an embedding vector for a single text string.
   */
  generateEmbedding(text: string, options?: EmbeddingOptions): Promise<number[]>;

  /**
   * Batch process multiple text strings into embedding vectors.
   */
  generateEmbeddings(texts: string[], options?: EmbeddingOptions): Promise<number[][]>;

  /**
   * Return the dimensionality of the generated vectors (e.g. 1536).
   */
  getDimensions(): number;

  /**
   * Return aggregated usage statistics (tokens, requests, errors).
   */
  getUsageStats(): EmbeddingUsageStats;

  /**
   * Reset usage statistics counters.
   */
  resetUsageStats(): void;
}
