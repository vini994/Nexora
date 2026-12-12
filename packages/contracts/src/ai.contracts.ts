import { z } from 'zod';

export const QueryIntentEnum = z.enum([
  'PROJECT_STATUS',
  'TASK_LOOKUP',
  'RISK_ANALYSIS',
  'MEETING_SUMMARY',
  'DOCUMENT_QA',
  'GENERAL',
]);
export type QueryIntent = z.infer<typeof QueryIntentEnum>;

export const RagQuerySchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, 'Query cannot be empty')
    .max(2000, 'Query exceeds 2000 characters'),
  projectId: z.string().uuid('Project ID must be a valid UUID').optional(),
  previousQuestions: z.array(z.string().max(500)).max(3).optional(),
  maxTokens: z.number().int().min(50).max(4000).optional().default(1000),
  temperature: z.number().min(0).max(1).optional().default(0.2),
});
export type RagQueryDto = z.infer<typeof RagQuerySchema>;

export const CitationDtoSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
  title: z.string(),
  snippet: z.string(),
  projectId: z.string().optional(),
  url: z.string().optional(),
});
export type CitationDto = z.infer<typeof CitationDtoSchema>;

export const RagResponseDtoSchema = z.object({
  answer: z.string(),
  intent: QueryIntentEnum,
  rewrittenQuery: z.string(),
  citations: z.array(CitationDtoSchema),
  contextItemsCount: z.number().int(),
  usage: z.object({
    inputTokens: z.number().int(),
    outputTokens: z.number().int(),
    totalTokens: z.number().int(),
    latencyMs: z.number().int(),
  }),
});
export type RagResponseDto = z.infer<typeof RagResponseDtoSchema>;

export const RiskSeverityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const ProjectRiskAnalysisQuerySchema = z.object({
  includeAiSignals: z.boolean().optional().default(true),
});
export type ProjectRiskAnalysisQueryDto = z.infer<typeof ProjectRiskAnalysisQuerySchema>;

export const IdentifiedRiskSchema = z.object({
  risk: z.string(),
  severity: RiskSeverityEnum,
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string()),
  affectedEntities: z.array(
    z.object({
      entityType: z.string(),
      entityId: z.string(),
      name: z.string(),
    }),
  ),
  recommendedAction: z.string(),
});
export type IdentifiedRisk = z.infer<typeof IdentifiedRiskSchema>;

export const ProjectRiskReportSchema = z.object({
  id: z.string().uuid().optional(),
  projectId: z.string().uuid(),
  overallScore: z.number().min(0).max(100),
  overallSeverity: RiskSeverityEnum,
  deterministicSignals: z.record(z.string(), z.unknown()),
  aiSignals: z.record(z.string(), z.unknown()),
  risks: z.array(IdentifiedRiskSchema),
  recommendedAction: z.string(),
  analyzedAt: z.string().datetime(),
});
export type ProjectRiskReport = z.infer<typeof ProjectRiskReportSchema>;

export const TenantAiBudgetSchema = z.object({
  tenantId: z.string().uuid(),
  monthlyTokenBudget: z.number().int().positive(),
  monthlyCostBudget: z.number().positive(),
  currentMonthTokens: z.number().int().nonnegative(),
  currentMonthCost: z.number().nonnegative(),
  hardLimitEnabled: z.boolean(),
  resetAt: z.string().datetime(),
});
export type TenantAiBudgetDto = z.infer<typeof TenantAiBudgetSchema>;

export const UpdateTenantAiBudgetSchema = z.object({
  monthlyTokenBudget: z.number().int().positive().optional(),
  monthlyCostBudget: z.number().positive().optional(),
  hardLimitEnabled: z.boolean().optional(),
});
export type UpdateTenantAiBudgetDto = z.infer<typeof UpdateTenantAiBudgetSchema>;

export type ContextItemType =
  | 'project'
  | 'task'
  | 'dependency'
  | 'meeting'
  | 'document'
  | 'comment'
  | 'github_activity'
  | 'calendar_activity'
  | 'decision';

export interface ContextItemProvenance {
  entityType: ContextItemType;
  entityId: string;
  projectId?: string;
  title: string;
  url?: string;
  author?: string;
  updatedAt?: string;
  metadata?: Record<string, unknown>;
}

export interface ContextItem {
  id: string;
  type: ContextItemType;
  title: string;
  content: string;
  tokenCount: number;
  score?: number;
  provenance: ContextItemProvenance;
}

export interface AssembledContext {
  items: ContextItem[];
  totalTokens: number;
  truncated: boolean;
  droppedItemCount: number;
}
