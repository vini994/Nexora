import { Injectable } from '@nestjs/common';
import type { RerankCandidate, RerankResult, RerankerProvider } from './reranker.interface';

@Injectable()
export class PassthroughRerankerProvider implements RerankerProvider {
  readonly providerName = 'passthrough';

  async rerank<T = unknown>(
    query: string,
    candidates: RerankCandidate<T>[],
    topK?: number,
  ): Promise<RerankResult<T>[]> {
    if (!candidates || candidates.length === 0) {
      return [];
    }

    const queryTokens = query
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 2);

    const scored: RerankResult<T>[] = candidates.map((c) => {
      let lexicalBonus = 0;
      const lowerContent = c.content.toLowerCase();

      for (const token of queryTokens) {
        if (lowerContent.includes(token)) {
          lexicalBonus += 0.2;
        }
      }

      const baseScore = c.originalScore ?? 0.5;
      const finalScore = Math.min(1.0, baseScore + lexicalBonus);

      return {
        id: c.id,
        score: Number(finalScore.toFixed(4)),
        candidate: c,
      };
    });

    // Sort descending by re-ranked score
    scored.sort((a, b) => b.score - a.score);

    return topK && topK > 0 ? scored.slice(0, topK) : scored;
  }
}
