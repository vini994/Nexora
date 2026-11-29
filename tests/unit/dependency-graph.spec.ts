import {
  analyzeImpact,
  type DependencyEdgeRecord,
  topologicalSort,
  traverseDownstream,
  traverseUpstream,
  wouldCreateCycle,
} from '../../apps/api/src/modules/tasks/dependency-graph';

describe('Deterministic Dependency Graph Algorithms (Unit)', () => {
  it('detects direct self-dependencies and directed cycles', () => {
    const edges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'A', targetTaskId: 'B', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'B', targetTaskId: 'C', dependencyType: 'BLOCKS' },
    ];

    // Self dependency
    expect(
      wouldCreateCycle(edges, {
        sourceTaskId: 'A',
        targetTaskId: 'A',
        dependencyType: 'BLOCKS',
      }).createsCycle,
    ).toBe(true);

    // Candidate C -> A closes cycle A -> B -> C -> A
    const cycle = wouldCreateCycle(edges, {
      sourceTaskId: 'C',
      targetTaskId: 'A',
      dependencyType: 'BLOCKS',
    });
    expect(cycle.createsCycle).toBe(true);
    expect(cycle.path).toBeDefined();

    // Candidate A -> D does not create cycle
    expect(
      wouldCreateCycle(edges, {
        sourceTaskId: 'A',
        targetTaskId: 'D',
        dependencyType: 'BLOCKS',
      }).createsCycle,
    ).toBe(false);

    // Candidate A BLOCKED_BY B (meaning B -> A) closes cycle with A -> B
    const blockedByCycle = wouldCreateCycle(edges, {
      sourceTaskId: 'A',
      targetTaskId: 'B',
      dependencyType: 'BLOCKED_BY',
    });
    expect(blockedByCycle.createsCycle).toBe(true);

    // Non-blocking dependencies (RELATED_TO) never create a blocking cycle
    expect(
      wouldCreateCycle(edges, {
        sourceTaskId: 'C',
        targetTaskId: 'A',
        dependencyType: 'RELATED_TO',
      }).createsCycle,
    ).toBe(false);
  });

  it('correctly sorts DAG nodes in topological order', () => {
    // A -> B, A -> C, B -> D, C -> D
    const edges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'A', targetTaskId: 'B', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'A', targetTaskId: 'C', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'B', targetTaskId: 'D', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'C', targetTaskId: 'D', dependencyType: 'BLOCKS' },
    ];

    const result = topologicalSort(['D', 'C', 'B', 'A'], edges);
    expect(result.hasCycle).toBe(false);

    const aIdx = result.order.indexOf('A');
    const bIdx = result.order.indexOf('B');
    const cIdx = result.order.indexOf('C');
    const dIdx = result.order.indexOf('D');

    expect(aIdx).toBeLessThan(bIdx);
    expect(aIdx).toBeLessThan(cIdx);
    expect(bIdx).toBeLessThan(dIdx);
    expect(cIdx).toBeLessThan(dIdx);
  });

  it('detects cycles in topologicalSort and handles independent nodes', () => {
    // Cyclic graph: A -> B -> C -> A
    const cyclicEdges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'A', targetTaskId: 'B', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'B', targetTaskId: 'C', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'C', targetTaskId: 'A', dependencyType: 'BLOCKS' },
    ];

    const cyclicResult = topologicalSort(['A', 'B', 'C', 'Isolated'], cyclicEdges);
    expect(cyclicResult.hasCycle).toBe(true);

    // Disjoint DAG with isolated node
    const disjointEdges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'A', targetTaskId: 'B', dependencyType: 'BLOCKS' },
    ];
    const disjointResult = topologicalSort(['Isolated', 'B', 'A'], disjointEdges);
    expect(disjointResult.hasCycle).toBe(false);
    expect(disjointResult.order.indexOf('A')).toBeLessThan(disjointResult.order.indexOf('B'));
    expect(disjointResult.order).toContain('Isolated');
  });

  it('traverses upstream and downstream dependencies with depths', () => {
    // T1 -> T2 -> T3 -> T4
    const edges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'T1', targetTaskId: 'T2', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'T2', targetTaskId: 'T3', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'T3', targetTaskId: 'T4', dependencyType: 'BLOCKS' },
    ];

    const downstreamFromT1 = traverseDownstream(edges, 'T1');
    expect(downstreamFromT1.taskIds).toEqual(['T2', 'T3', 'T4']);
    expect(downstreamFromT1.depths).toEqual({ T2: 1, T3: 2, T4: 3 });

    const upstreamFromT4 = traverseUpstream(edges, 'T4');
    expect(upstreamFromT4.taskIds).toEqual(['T3', 'T2', 'T1']);
    expect(upstreamFromT4.depths).toEqual({ T3: 1, T2: 2, T1: 3 });
  });

  it('computes impact analysis metrics and subgraph order', () => {
    // Root -> (Branch1, Branch2), Branch1 -> Leaf, Branch2 -> Leaf
    const edges: DependencyEdgeRecord[] = [
      { sourceTaskId: 'Root', targetTaskId: 'Branch1', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'Root', targetTaskId: 'Branch2', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'Branch1', targetTaskId: 'Leaf', dependencyType: 'BLOCKS' },
      { sourceTaskId: 'Branch2', targetTaskId: 'Leaf', dependencyType: 'BLOCKS' },
    ];

    const impact = analyzeImpact(edges, 'Root');
    expect(impact.taskId).toBe('Root');
    expect(impact.directBlockedCount).toBe(2);
    expect(impact.totalImpactedCount).toBe(3);
    expect(impact.maxDepth).toBe(2);
    expect(impact.impactedTaskIds).toEqual(expect.arrayContaining(['Branch1', 'Branch2', 'Leaf']));
    expect(impact.topologicalOrder[0]).toBe('Root');
    expect(impact.topologicalOrder[impact.topologicalOrder.length - 1]).toBe('Leaf');
  });
});
