import { DeterministicLLMProvider } from '@nexora/intelligence';
import { ProjectExecutionPlanSchema } from '@nexora/contracts';

describe('Local project plan generation', () => {
  const llm = new DeterministicLLMProvider();

  it('creates source-backed tasks and only sequences explicitly ordered clauses', async () => {
    const reply = await llm.generateText(
      JSON.stringify({
        sources: [
          {
            id: 'brief',
            text: 'Complete authentication. Publish help pages; then validate signup.',
          },
          { id: 'doc-1', text: 'Enable beta reporting.' },
          { id: 'context', text: 'Existing project metadata' },
        ],
      }),
      { purpose: 'project-planning' },
    );
    const plan = ProjectExecutionPlanSchema.parse(JSON.parse(reply.content));
    expect(plan.tasks.map(({ title }) => title)).toEqual([
      'Complete authentication.',
      'Publish help pages',
      'validate signup.',
      'Enable beta reporting.',
    ]);
    expect(plan.tasks[3]).toMatchObject({ sources: ['doc-1'], skill: null });
    expect(plan.dependencies).toEqual([
      expect.objectContaining({ before: 'task-2', after: 'task-3' }),
    ]);
  });

  it('bounds long source text to the plan schema and rejects an empty source set', async () => {
    const invoke = (text: string) =>
      llm.generateText(JSON.stringify({ sources: [{ id: 'brief', text }] }), {
        purpose: 'project-planning',
      });
    const reply = await invoke('x'.repeat(3000));
    expect(ProjectExecutionPlanSchema.safeParse(JSON.parse(reply.content)).success).toBe(true);
    await expect(invoke(' ')).rejects.toThrow('No planning source text');
  });
});
