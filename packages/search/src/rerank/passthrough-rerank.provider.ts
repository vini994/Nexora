import { Injectable } from '@nestjs/common';
import type { SearchResultItem } from '@nexora/contracts';
import type { RerankProvider } from './rerank.interface';

@Injectable()
export class PassthroughRerankProvider implements RerankProvider {
  async rerank(
    items: SearchResultItem[],
    _query: string,
    topN?: number,
  ): Promise<SearchResultItem[]> {
    // Sort descending by score
    const sorted = [...items].sort((a, b) => b.score - a.score);
    return topN && topN > 0 ? sorted.slice(0, topN) : sorted;
  }
}
