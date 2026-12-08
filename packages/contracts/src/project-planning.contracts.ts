import { z } from 'zod';

const key = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const sentence = z.string().trim().min(1).max(500);
const points = z.array(sentence).max(24);
const references = z.array(key).min(1).max(8);

export const SubmitProductBriefSchema = z
  .object({
    brief: z.string().trim().min(1).max(12000).optional(),
    documentIds: z.array(z.uuid()).max(8).default([]),
    contextProjectId: z.uuid().optional(),
    deadline: z.iso.datetime({ offset: true }).optional(),
    candidates: z
      .array(
        z
          .object({
            userId: z.uuid(),
            skills: z.array(key).min(1).max(12),
            capacityHours: z.number().positive().max(80),
          })
          .strict(),
      )
      .max(20)
      .default([]),
  })
  .strict()
  .refine(
    (value) => Boolean(value.brief || value.documentIds.length),
    'Supply a brief or documents',
  )
  .refine(
    (value) =>
      new Set(value.candidates.map((candidate) => candidate.userId)).size ===
      value.candidates.length,
    'Owner candidates must be unique',
  );

export const ProjectExecutionPlanSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    summary: sentence,
    requirements: z
      .array(z.object({ id: key, description: sentence, sources: references }).strict())
      .min(1)
      .max(24),
    ambiguities: points,
    assumptions: points,
    constraints: points,
    deliverables: points.min(1),
    acceptanceCriteria: points.min(1),
    milestones: z
      .array(
        z
          .object({
            id: key,
            title: z.string().trim().min(1).max(140),
            criteria: points.min(1).max(8),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    tasks: z
      .array(
        z
          .object({
            id: key,
            milestoneId: key,
            parentId: key.nullable(),
            title: z.string().trim().min(1).max(255),
            description: sentence,
            priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
            effortHours: z.number().positive().max(500),
            skill: key.nullable(),
            requirements: z.array(key).min(1).max(12),
            rationale: sentence,
            sources: references,
            acceptanceCriteria: points.min(1).max(7),
          })
          .strict(),
      )
      .min(1)
      .max(24),
    dependencies: z
      .array(
        z.object({ before: key, after: key, rationale: sentence, sources: references }).strict(),
      )
      .max(48),
  })
  .strict();

export const PlanVersionRequestSchema = z.object({ version: z.number().int().positive() }).strict();
export const EditProjectPlanSchema = PlanVersionRequestSchema.extend({
  content: ProjectExecutionPlanSchema,
});
export type ProductBrief = z.infer<typeof SubmitProductBriefSchema>;
export type ProjectExecutionPlan = z.infer<typeof ProjectExecutionPlanSchema>;
