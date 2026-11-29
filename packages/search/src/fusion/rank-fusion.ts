import type { SearchResultItem } from '@nexora/contracts';

export interface FusionOptions {
  k?: number;
  keywordWeight?: number;
  vectorWeight?: number;
}

export function reciprocalRankFusion(
  keywordResults: SearchResultItem[],
  vectorResults: SearchResultItem[],
  options: FusionOptions = {},
): SearchResultItem[] {
  const k = options.k ?? 60;
  const keywordWeight = options.keywordWeight ?? 0.5;
  const vectorWeight = options.vectorWeight ?? 0.5;

  const itemMap = new Map<
    string,
    {
      item: SearchResultItem;
      rrfScore: number;
      keywordRank?: number;
      vectorRank?: number;
      keywordScore?: number;
      vectorScore?: number;
    }
  >();

  // Helper key to uniquely identify entity across types
  const getEntityKey = (item: SearchResultItem): string => `${item.entityType}:${item.id}`;

  // 1. Process keyword results
  keywordResults.forEach((item, index) => {
    const rank = index + 1;
    const key = getEntityKey(item);
    const rrfContribution = keywordWeight / (k + rank);

    itemMap.set(key, {
      item,
      rrfScore: rrfContribution,
      keywordRank: rank,
      keywordScore: item.score,
    });
  });

  // 2. Process vector results
  vectorResults.forEach((item, index) => {
    const rank = index + 1;
    const key = getEntityKey(item);
    const rrfContribution = vectorWeight / (k + rank);

    const existing = itemMap.get(key);
    if (existing) {
      existing.rrfScore += rrfContribution;
      existing.vectorRank = rank;
      existing.vectorScore = item.score;
      // If vector result has snippet, retain or merge
      if (item.snippet && !existing.item.snippet) {
        existing.item.snippet = item.snippet;
      }
    } else {
      itemMap.set(key, {
        item,
        rrfScore: rrfContribution,
        vectorRank: rank,
        vectorScore: item.score,
      });
    }
  });

  // 3. Collect and sort by combined RRF score descending
  const combined = Array.from(itemMap.values()).map((entry) => {
    const res: SearchResultItem = {
      ...entry.item,
      score: Number(entry.rrfScore.toFixed(6)),
      keywordScore: entry.keywordScore,
      vectorScore: entry.vectorScore,
    };
    return res;
  });

  combined.sort((a, b) => b.score - a.score);

  // 4. Normalize scores to [0, 1] relative to the top match
  const maxScore = combined[0]?.score ?? 0;
  if (maxScore > 0) {
    combined.forEach((item) => {
      item.score = Number((item.score / maxScore).toFixed(4));
    });
  }

  return combined;
}
