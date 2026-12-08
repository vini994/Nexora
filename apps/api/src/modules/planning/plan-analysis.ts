import type { ProjectExecutionPlan } from '@nexora/contracts';
import { topologicalSort, type DependencyEdgeRecord } from '../tasks/dependency-graph';

const edge = (before: string, after: string): DependencyEdgeRecord => ({
  sourceTaskId: before,
  targetTaskId: after,
  dependencyType: 'BLOCKS',
});

function index<T extends { id: string }>(values: T[]) {
  const result = new Map(values.map((value) => [value.id, value]));
  if (result.size !== values.length) throw new Error('Duplicate identifiers');
  return result;
}

export function analyzePlan(
  plan: ProjectExecutionPlan,
  sourceIds: string[],
  deadline?: string,
  now = new Date(),
) {
  const tasks = index(plan.tasks);
  const milestones = index(plan.milestones);
  const requirements = index(plan.requirements);
  const sources = new Set(sourceIds);
  const parentEdges: DependencyEdgeRecord[] = [];
  const dependencies: DependencyEdgeRecord[] = [];
  const dependencyKeys = new Set<string>();
  const validSources = (ids: string[]) => ids.every((id) => sources.has(id));

  for (const requirement of plan.requirements) {
    if (!validSources(requirement.sources)) throw new Error('Unknown requirement source');
  }
  for (const task of plan.tasks) {
    if (
      !milestones.has(task.milestoneId) ||
      !task.requirements.every((id) => requirements.has(id)) ||
      !validSources(task.sources)
    )
      throw new Error('Unknown task milestone, requirement or source');
    if (task.parentId) {
      const parent = tasks.get(task.parentId);
      if (!parent || parent.milestoneId !== task.milestoneId)
        throw new Error('Invalid parent task');
      parentEdges.push(edge(parent.id, task.id));
    }
  }
  for (const { before, after, sources: refs } of plan.dependencies) {
    const pair = `${before}/${after}`;
    if (!tasks.has(before) || !tasks.has(after) || !validSources(refs) || dependencyKeys.has(pair))
      throw new Error('Invalid or duplicate dependency');
    dependencyKeys.add(pair);
    dependencies.push(edge(before, after));
  }
  const creation = topologicalSort([...tasks.keys()], parentEdges);
  const scheduled = topologicalSort([...tasks.keys()], dependencies);
  if (creation.hasCycle || scheduled.hasCycle)
    throw new Error('The task hierarchy or dependency graph contains a cycle');

  const paths = new Map<string, { hours: number; path: string[] }>();
  let critical = { hours: 0, path: [] as string[] };
  for (const id of scheduled.order) {
    const preceding = dependencies
      .filter((item) => item.targetTaskId === id)
      .map((item) => paths.get(item.sourceTaskId)!)
      .reduce((best, item) => (item.hours > best.hours ? item : best), {
        hours: 0,
        path: [] as string[],
      });
    const candidate = {
      hours: preceding.hours + tasks.get(id)!.effortHours,
      path: [...preceding.path, id],
    };
    paths.set(id, candidate);
    if (candidate.hours > critical.hours) critical = candidate;
  }
  return {
    creationOrder: creation.order,
    order: scheduled.order,
    criticalPath: critical.path,
    criticalHours: critical.hours,
    totalEffortHours: plan.tasks.reduce((hours, task) => hours + task.effortHours, 0),
    impossibleDeadline: Boolean(
      deadline && new Date(deadline).getTime() - now.getTime() < critical.hours * 3600000,
    ),
  };
}
