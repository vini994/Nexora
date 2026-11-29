import { reciprocalRankFusion } from '../../packages/search/src/fusion/rank-fusion';
import type { SearchResultItem } from '@nexora/contracts';

describe('Search Fusion - Reciprocal Rank Fusion (RRF)', () => {
  const createMockItem = (
    id: string,
    entityType: SearchResultItem['entityType'] = 'DOCUMENT',
    title = `Title ${id}`,
    score = 0.5,
  ): SearchResultItem => ({
    id,
    entityType,
    title,
    content: `Content for ${id}`,
    snippet: `Snippet for ${id}`,
    score,
    createdAt: new Date().toISOString(),
  });

  it('should rank items appearing at the top of multiple result lists higher', () => {
    const item1 = createMockItem('item-1');
    const item2 = createMockItem('item-2');
    const item3 = createMockItem('item-3');

    // keyword: item1 (#1), item2 (#2)
    const keywordList = [item1, item2];
    // vector: item2 (#1), item1 (#2), item3 (#3)
    const vectorList = [item2, item1, item3];

    const fused = reciprocalRankFusion(keywordList, vectorList, { k: 60 });

    expect(fused.length).toBe(3);
    const top0 = fused[0]!;
    const top1 = fused[1]!;
    const top2 = fused[2]!;

    expect(['item-1', 'item-2']).toContain(top0.id);
    expect(['item-1', 'item-2']).toContain(top1.id);
    expect(top2.id).toBe('item-3');

    // item-1 and item-2 have higher scores than single-list item-3
    expect(top0.score).toBeGreaterThan(top2.score);
    expect(top1.score).toBeGreaterThan(top2.score);
  });

  it('should normalize scores into the [0, 1] interval relative to top score', () => {
    const listA = [createMockItem('a'), createMockItem('b')];
    const listB = [createMockItem('b'), createMockItem('c')];

    const fused = reciprocalRankFusion(listA, listB, { k: 60 });

    for (const item of fused) {
      expect(item.score).toBeGreaterThanOrEqual(0);
      expect(item.score).toBeLessThanOrEqual(1.0);
    }

    // Top item should have normalized score of 1.0
    expect(fused[0]?.score).toBe(1.0);
  });

  it('should respect custom ranking weights per input list', () => {
    const itemA = createMockItem('a');
    const itemB = createMockItem('b');

    // Keyword weight = 0.9, Vector weight = 0.1
    const list1 = [itemA];
    const list2 = [itemB];

    const fused = reciprocalRankFusion(list1, list2, {
      k: 60,
      keywordWeight: 0.9,
      vectorWeight: 0.1,
    });

    const top0 = fused[0]!;
    const top1 = fused[1]!;

    expect(top0.id).toBe('a');
    expect(top1.id).toBe('b');
    expect(top0.score).toBe(1.0);
    expect(top1.score).toBeLessThan(0.5);
  });

  it('should return empty array when all input result lists are empty', () => {
    const fused = reciprocalRankFusion([], [], { k: 60 });
    expect(fused).toEqual([]);
  });

  it('should handle single list input correctly without losing items', () => {
    const items = [createMockItem('1'), createMockItem('2'), createMockItem('3')];
    const fused = reciprocalRankFusion(items, [], { k: 60 });

    expect(fused.length).toBe(3);
    expect(fused.map((i: SearchResultItem) => i.id)).toEqual(['1', '2', '3']);
  });

  it('should correctly distinguish items across distinct entity types', () => {
    const taskItem = createMockItem('uuid-1', 'TASK');
    const docItem = createMockItem('uuid-1', 'DOCUMENT'); // same id, different entity type

    const fused = reciprocalRankFusion([taskItem], [docItem], { k: 60 });
    // Since unique key is `${entityType}:${id}`, both should be retained
    expect(fused.length).toBe(2);
    expect(fused.map((i: SearchResultItem) => i.entityType)).toContain('TASK');
    expect(fused.map((i: SearchResultItem) => i.entityType)).toContain('DOCUMENT');
  });
});
