import { z } from 'zod';

export const WorkspaceInsightStatuses = [
  'OPEN',
  'ACKNOWLEDGED',
  'DISMISSED',
  'RESOLVED',
  'CONFIRMED',
] as const;
export const WorkspaceSignalKinds = [
  'BLOCKER',
  'DECISION',
  'DELAY',
  'COMMITMENT',
  'DEPENDENCY',
] as const;
export const WorkspaceImpactSchema = z.object({
  taskId: z.uuid(),
  affected: z.array(z.string().uuid()),
  criticalPath: z.array(z.string().uuid()),
  criticalHours: z.number().nullable(),
  delayHours: z.number().nullable(),
  milestones: z.array(z.uuid()),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  assumptions: z.array(z.string()),
});
export type WorkspaceImpact = z.infer<typeof WorkspaceImpactSchema>;
