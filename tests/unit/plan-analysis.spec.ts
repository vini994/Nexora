import { ProjectExecutionPlanSchema } from '@nexora/contracts';
import { analyzePlan } from '../../apps/api/src/modules/planning/plan-analysis';

function fixture() {
  const task = {
    milestoneId: 'launch',
    parentId: null,
    title: 'Task',
    description: 'Deliver work',
    priority: 'HIGH',
    effortHours: 4,
    skill: null,
    requirements: ['goal'],
    rationale: 'Required',
    sources: ['brief'],
    acceptanceCriteria: ['Validated'],
  };
  return ProjectExecutionPlanSchema.parse({
    name: 'Launch',
    summary: 'Launch product',
    requirements: [{ id: 'goal', description: 'Launch', sources: ['brief'] }],
    ambiguities: [],
    assumptions: [],
    constraints: [],
    deliverables: ['Launch'],
    acceptanceCriteria: ['Signed off'],
    milestones: [{ id: 'launch', title: 'Launch', criteria: ['Approval'] }],
    tasks: [
      { ...task, id: 'test' },
      { ...task, id: 'release', effortHours: 3 },
      { ...task, id: 'comms', effortHours: 5 },
    ],
    dependencies: [
      { before: 'test', after: 'release', rationale: 'Test before deploying', sources: ['brief'] },
    ],
  });
}

describe('Execution plan graph analysis', () => {
  it('computes the longest serial chain across parallel work and detects short deadlines', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    expect(analyzePlan(fixture(), ['brief'], '2026-12-06T06:59:00Z', now)).toMatchObject({
      criticalPath: ['test', 'release'],
      criticalHours: 7,
      totalEffortHours: 12,
      impossibleDeadline: true,
    });
    expect(analyzePlan(fixture(), ['brief'], '2026-12-06T07:00:00Z', now).impossibleDeadline).toBe(
      false,
    );
  });

  it('rejects cyclic dependencies and hierarchy independently', () => {
    const plan = fixture();
    plan.dependencies.push({
      before: 'release',
      after: 'test',
      rationale: 'Cyclic',
      sources: ['brief'],
    });
    expect(() => analyzePlan(plan, ['brief'])).toThrow('cycle');
    plan.dependencies.pop();
    plan.tasks[0]!.parentId = 'release';
    plan.tasks[1]!.parentId = 'test';
    expect(() => analyzePlan(plan, ['brief'])).toThrow('cycle');
  });

  it('rejects invented source and dependency references', () => {
    const plan = fixture();
    expect(() => analyzePlan(plan, [])).toThrow('source');
    plan.dependencies[0]!.after = 'missing';
    expect(() => analyzePlan(plan, ['brief'])).toThrow('dependency');
  });
});
