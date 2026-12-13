import { ProjectExecutionPlanSchema } from '@nexora/contracts';
import { z } from 'zod';

const promptSchema = z.object({
  sources: z.array(z.object({ id: z.string(), text: z.string() })),
  deadline: z.string().optional(),
});

export function deterministicProjectPlan(prompt: string): string {
  const { sources, deadline } = promptSchema.parse(JSON.parse(prompt));
  const entries = sources
    .filter(({ id }) => id !== 'context')
    .flatMap(({ id, text }) =>
      text
        .split(/\r?\n|;|(?<=[.!?])\s+/)
        .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim())
        .filter(Boolean)
        .map((line) => ({ source: id, line: line.slice(0, 480) })),
    )
    .slice(0, 24);
  const first = entries[0];
  if (!first) throw new Error('No planning source text');

  const requirements = entries.map(({ source, line }, index) => ({
    id: 'requirement-' + (index + 1),
    description: line,
    sources: [source],
  }));
  const criteria = entries.map(({ line }) => ('Confirm completion of: ' + line).slice(0, 500));
  const tasks = entries.map(({ source, line }, index) => ({
    id: 'task-' + (index + 1),
    milestoneId: 'brief-delivery',
    parentId: null,
    title: line.replace(/^(?:then|next)[,:]?\s+/i, '').slice(0, 255) || line.slice(0, 255),
    description: line,
    priority: 'MEDIUM',
    effortHours: 4,
    skill: null,
    requirements: [requirements[index]!.id],
    rationale: 'This task follows a statement in the submitted brief or document.',
    sources: [source],
    acceptanceCriteria: [criteria[index]!],
  }));
  const dependencies = entries.flatMap(({ source, line }, index) =>
    index > 0 && /^(?:then|next)[,:]?\s+/i.test(line)
      ? [
          {
            before: tasks[index - 1]!.id,
            after: tasks[index]!.id,
            rationale: 'The source places this step after the preceding step.',
            sources: [...new Set([entries[index - 1]!.source, source])],
          },
        ]
      : [],
  );

  return JSON.stringify(
    ProjectExecutionPlanSchema.parse({
      name: first.line.replace(/[.!?]$/, '').slice(0, 120) || 'Project plan',
      summary: first.line,
      requirements,
      ambiguities: ['Review task boundaries, ownership and acceptance evidence before applying.'],
      assumptions: ['Local planning uses a provisional four-hour estimate per task.'],
      constraints: deadline ? ['Requested completion deadline: ' + deadline] : [],
      deliverables: requirements.map(({ description }) => description),
      acceptanceCriteria: criteria,
      milestones: [
        { id: 'brief-delivery', title: 'Brief delivery', criteria: criteria.slice(0, 8) },
      ],
      tasks,
      dependencies,
    }),
  );
}
