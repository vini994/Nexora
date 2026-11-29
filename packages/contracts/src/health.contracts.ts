import { z } from 'zod';

export const DependencyStatusSchema = z.enum(['up', 'down', 'skipped']);
export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;

export const DependencyCheckSchema = z.object({
  status: DependencyStatusSchema,
  latencyMs: z.number().nonnegative().optional(),
  message: z.string().optional(),
});
export type DependencyCheck = z.infer<typeof DependencyCheckSchema>;

export const LivenessResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
});
export type LivenessResponse = z.infer<typeof LivenessResponseSchema>;

export const ReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.string(),
  timestamp: z.string(),
  checks: z.record(z.string(), DependencyCheckSchema),
});
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
