export const RERANKER_PROVIDER_TOKEN = Symbol('RERANKER_PROVIDER_TOKEN');

export interface RerankCandidate<T = unknown> {
  id: string;
  content: string;
  originalScore?: number;
  data?: T;
}

export interface RerankResult<T = unknown> {
  id: string;
  score: number;
  candidate: RerankCandidate<T>;
}

export interface RerankerProvider {
  readonly providerName: string;

  /**
   * Re-scores and re-ranks candidate documents/entities given the user query.
   */
  rerank<T = unknown>(
    query: string,
    candidates: RerankCandidate<T>[],
    topK?: number,
  ): Promise<RerankResult<T>[]>;
}
