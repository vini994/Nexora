import type { WorkspaceImpact } from '@nexora/contracts';
import {
  analyzeImpact,
  toDirectedBlockingEdge,
  topologicalSort,
  type DependencyEdgeRecord,
} from '../tasks/dependency-graph';

interface WorkTask {
  id: string;
  estimatedHours: number | null;
  dueDate: Date | null;
  parentTaskId: string | null;
}

export function estimateImpact(
  tasks: WorkTask[],
  edges: DependencyEdgeRecord[],
  root: string,
  delayHint: number | null,
  milestoneIds: ReadonlySet<string>,
  incomplete = false,
  now = new Date(),
): WorkspaceImpact {
  const graph = analyzeImpact(edges, root);
  const affected = graph.impactedTaskIds;
  const related = new Set([root, ...affected]);
  const subset = edges.filter(
    (edge) => related.has(edge.sourceTaskId) && related.has(edge.targetTaskId),
  );
  const order = topologicalSort([...related], subset);
  const lookup = new Map(tasks.map((task) => [task.id, task]));
  const milestones = new Set<string>();
  for (const id of related) {
    let current: string | null = id;
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      if (milestoneIds.has(current)) milestones.add(current);
      visited.add(current);
      current = lookup.get(current)?.parentTaskId ?? null;
    }
  }
  const unknown =
    incomplete ||
    order.hasCycle ||
    order.order.some((id) => lookup.get(id)?.estimatedHours == null);
  const lengths = new Map<string, { hours: number; path: string[] }>();
  let longest = { hours: 0, path: [] as string[] };
  if (!unknown) {
    for (const id of order.order) {
      const best = subset
        .map(toDirectedBlockingEdge)
        .filter((edge) => edge?.to === id)
        .map((edge) => lengths.get(edge!.from)!)
        .reduce((left, right) => (right.hours > left.hours ? right : left), {
          hours: 0,
          path: [] as string[],
        });
      const entry = {
        hours: best.hours + lookup.get(id)!.estimatedHours!,
        path: [...best.path, id],
      };
      lengths.set(id, entry);
      if (entry.hours >= longest.hours) longest = entry;
    }
  }
  const due = lookup.get(root)?.dueDate;
  const predicted =
    !unknown && delayHint !== null && due
      ? Math.max(
          delayHint,
          ...order.order.flatMap((id) => {
            const target = lookup.get(id)?.dueDate;
            if (!target || id === root) return [];
            const elapsedAfterRoot =
              lengths.get(id)!.hours - (lookup.get(root)?.estimatedHours ?? 0);
            return [
              (Math.max(now.getTime(), due.getTime() + delayHint * 3600000) +
                elapsedAfterRoot * 3600000 -
                target.getTime()) /
                3600000,
            ];
          }),
        )
      : null;
  return {
    taskId: root,
    affected,
    criticalPath: longest.path,
    criticalHours: unknown ? null : longest.hours,
    delayHours: predicted,
    milestones: [...milestones],
    confidence: unknown || predicted === null ? 'LOW' : 'MEDIUM',
    assumptions: [
      'Finish-to-start dependencies and continuous elapsed hours',
      'Stored effort is an estimate. Allocation, parallel capacity and working calendars are unavailable',
      ...(incomplete ? ['Project graph exceeds the analysis bound'] : []),
      ...(predicted === null
        ? ['A confirmed delay duration, due date or effort estimate is missing']
        : []),
    ],
  };
}
