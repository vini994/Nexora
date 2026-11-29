export type GraphDependencyType = 'BLOCKS' | 'BLOCKED_BY' | 'RELATED_TO' | 'DUPLICATES';

export interface DependencyEdgeRecord {
  sourceTaskId: string;
  targetTaskId: string;
  dependencyType: GraphDependencyType;
}

export interface DirectedEdge {
  from: string;
  to: string;
}

export interface DirectedGraph {
  forward: Map<string, Set<string>>;
  reverse: Map<string, Set<string>>;
}

export function toDirectedBlockingEdge(edge: DependencyEdgeRecord): DirectedEdge | null {
  if (edge.dependencyType === 'BLOCKS') {
    return { from: edge.sourceTaskId, to: edge.targetTaskId };
  }
  if (edge.dependencyType === 'BLOCKED_BY') {
    return { from: edge.targetTaskId, to: edge.sourceTaskId };
  }
  return null;
}

export function buildDirectedBlockingGraph(edges: readonly DependencyEdgeRecord[]): DirectedGraph {
  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();

  for (const edge of edges) {
    const directed = toDirectedBlockingEdge(edge);
    if (!directed) {
      continue;
    }

    let fwdSet = forward.get(directed.from);
    if (!fwdSet) {
      fwdSet = new Set<string>();
      forward.set(directed.from, fwdSet);
    }
    fwdSet.add(directed.to);

    let revSet = reverse.get(directed.to);
    if (!revSet) {
      revSet = new Set<string>();
      reverse.set(directed.to, revSet);
    }
    revSet.add(directed.from);
  }

  return { forward, reverse };
}

export function wouldCreateCycle(
  edges: readonly DependencyEdgeRecord[],
  candidate: DependencyEdgeRecord,
): { createsCycle: boolean; path?: string[] } {
  const directed = toDirectedBlockingEdge(candidate);
  if (!directed) {
    return { createsCycle: false };
  }

  if (directed.from === directed.to) {
    return { createsCycle: true, path: [directed.from, directed.to] };
  }

  const { forward } = buildDirectedBlockingGraph(edges);

  // Check if `directed.from` is reachable from `directed.to`
  const queue: string[] = [directed.to];
  const visited = new Set<string>([directed.to]);
  const parent = new Map<string, string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === directed.from) {
      const path: string[] = [directed.from];
      let cursor = current;
      while (parent.has(cursor)) {
        const prev = parent.get(cursor)!;
        path.unshift(prev);
        cursor = prev;
      }
      path.push(directed.to);
      return { createsCycle: true, path };
    }

    const neighbors = forward.get(current);
    if (!neighbors) {
      continue;
    }
    for (const next of neighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        parent.set(next, current);
        queue.push(next);
      }
    }
  }

  return { createsCycle: false };
}

function bfsTraversal(
  adjacency: Map<string, Set<string>>,
  startId: string,
): { taskIds: string[]; depths: Record<string, number> } {
  const visited = new Set<string>([startId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: startId, depth: 0 }];
  const taskIds: string[] = [];
  const depths: Record<string, number> = {};

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = adjacency.get(current.id);
    if (!neighbors) {
      continue;
    }

    const sortedNeighbors = Array.from(neighbors).sort();
    for (const next of sortedNeighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        const nextDepth = current.depth + 1;
        taskIds.push(next);
        depths[next] = nextDepth;
        queue.push({ id: next, depth: nextDepth });
      }
    }
  }

  return { taskIds, depths };
}

export function traverseUpstream(
  edges: readonly DependencyEdgeRecord[],
  taskId: string,
): { taskIds: string[]; depths: Record<string, number> } {
  const { reverse } = buildDirectedBlockingGraph(edges);
  return bfsTraversal(reverse, taskId);
}

export function traverseDownstream(
  edges: readonly DependencyEdgeRecord[],
  taskId: string,
): { taskIds: string[]; depths: Record<string, number> } {
  const { forward } = buildDirectedBlockingGraph(edges);
  return bfsTraversal(forward, taskId);
}

export function topologicalSort(
  nodeIds: readonly string[],
  edges: readonly DependencyEdgeRecord[],
): { hasCycle: boolean; order: string[] } {
  const nodes = Array.from(new Set(nodeIds)).sort();
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, Set<string>>();

  for (const id of nodes) {
    inDegree.set(id, 0);
    adjacency.set(id, new Set<string>());
  }

  for (const edge of edges) {
    const directed = toDirectedBlockingEdge(edge);
    if (!directed) {
      continue;
    }
    if (!inDegree.has(directed.from) || !inDegree.has(directed.to)) {
      continue;
    }
    const targets = adjacency.get(directed.from)!;
    if (!targets.has(directed.to)) {
      targets.add(directed.to);
      inDegree.set(directed.to, (inDegree.get(directed.to) ?? 0) + 1);
    }
  }

  const queue = nodes.filter((id) => inDegree.get(id) === 0).sort();
  const order: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);

    const neighbors = Array.from(adjacency.get(current) ?? []).sort();
    for (const next of neighbors) {
      const updated = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, updated);
      if (updated === 0) {
        queue.push(next);
        queue.sort();
      }
    }
  }

  return {
    hasCycle: order.length !== nodes.length,
    order,
  };
}

export interface ImpactAnalysisResult {
  taskId: string;
  directBlockedCount: number;
  totalImpactedCount: number;
  maxDepth: number;
  impactedTaskIds: string[];
  depths: Record<string, number>;
  topologicalOrder: string[];
}

export function analyzeImpact(
  edges: readonly DependencyEdgeRecord[],
  taskId: string,
): ImpactAnalysisResult {
  const downstream = traverseDownstream(edges, taskId);
  const directBlockedCount = Object.values(downstream.depths).filter((d) => d === 1).length;
  const maxDepth = Object.values(downstream.depths).reduce((max, d) => Math.max(max, d), 0);

  const subgraphNodes = [taskId, ...downstream.taskIds];
  const topo = topologicalSort(subgraphNodes, edges);

  return {
    taskId,
    directBlockedCount,
    totalImpactedCount: downstream.taskIds.length,
    maxDepth,
    impactedTaskIds: downstream.taskIds,
    depths: downstream.depths,
    topologicalOrder: topo.order,
  };
}
