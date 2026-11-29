export const EMBEDDING_PROVIDER_TOKEN = Symbol('EMBEDDING_PROVIDER_TOKEN');

export interface EmbeddingProvider {
  readonly providerName: string;
  readonly dimensions: number;

  /**
   * Generates a vector embedding for a single text.
   */
  generateEmbedding(text: string): Promise<number[]>;

  /**
   * Generates vector embeddings in batch.
   */
  generateEmbeddings(texts: string[]): Promise<number[][]>;
}
