import { estimateImpact } from '../../apps/api/src/modules/workspace-intelligence/impact';

const root = 'auth',
  deploy = 'deploy',
  release = 'release';
const at = new Date('2026-12-07T00:00:00Z');
const tasks = [
  { id: root, estimatedHours: 3, dueDate: new Date('2026-12-07T04:00:00Z'), parentTaskId: null },
  {
    id: deploy,
    estimatedHours: 4,
    dueDate: new Date('2026-12-07T09:00:00Z'),
    parentTaskId: release,
  },
  { id: release, estimatedHours: 2, dueDate: new Date('2026-12-07T10:00:00Z'), parentTaskId: null },
];
const edges = [
  { sourceTaskId: root, targetTaskId: deploy, dependencyType: 'BLOCKS' as const },
  { sourceTaskId: release, targetTaskId: deploy, dependencyType: 'BLOCKED_BY' as const },
];

test('propagates a delay across two blocking edges and identifies the milestone', () => {
  expect(estimateImpact(tasks, edges, root, 8, new Set([release]), false, at)).toMatchObject({
    affected: [deploy, release],
    criticalPath: [root, deploy, release],
    criticalHours: 9,
    delayHours: 8,
    milestones: [release],
  });
});

test('retains reachability and leaves estimates unknown when evidence is incomplete', () => {
  expect(
    estimateImpact(
      tasks.map((t) => ({ ...t, estimatedHours: null })),
      edges,
      root,
      null,
      new Set(),
      false,
      at,
    ),
  ).toMatchObject({
    affected: [deploy, release],
    criticalHours: null,
    delayHours: null,
    confidence: 'LOW',
  });
});
