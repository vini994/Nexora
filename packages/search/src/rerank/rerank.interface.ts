import type { SearchResultItem } from '@nexora/contracts';

export const RERANK_PROVIDER_TOKEN = Symbol('RERANK_PROVIDER_TOKEN');

export interface RerankProvider {
  /**
   * Re-ranks a list of candidate search result items given the user query.
   */
  rerank(items: SearchResultItem[], query: string, topN?: number): Promise<SearchResultItem[]>;
}
