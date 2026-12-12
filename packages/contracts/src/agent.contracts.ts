import { z } from 'zod';
import type { PermissionCode } from './auth.contracts';

export const AgentRunStatus = {
  QUEUED: 'QUEUED',
  PLANNING: 'PLANNING',
  WAITING_FOR_APPROVAL: 'WAITING_FOR_APPROVAL',
  EXECUTING: 'EXECUTING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type AgentRunStatus = (typeof AgentRunStatus)[keyof typeof AgentRunStatus];
export const AgentRunStatusEnum = z.enum([
  'QUEUED',
  'PLANNING',
  'WAITING_FOR_APPROVAL',
  'EXECUTING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
]);

export const AgentActionStatus = {
  PENDING: 'PENDING',
  WAITING_APPROVAL: 'WAITING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  EXECUTING: 'EXECUTING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
} as const;
export type AgentActionStatus = (typeof AgentActionStatus)[keyof typeof AgentActionStatus];
export const AgentActionStatusEnum = z.enum([
  'PENDING',
  'WAITING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'EXECUTING',
  'COMPLETED',
  'FAILED',
  'SKIPPED',
]);

export const ToolRiskLevel = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type ToolRiskLevel = (typeof ToolRiskLevel)[keyof typeof ToolRiskLevel];
export const ToolRiskLevelEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const AgentApprovalStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  EXECUTED: 'EXECUTED',
} as const;
export type AgentApprovalStatus = (typeof AgentApprovalStatus)[keyof typeof AgentApprovalStatus];
export const AgentApprovalStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
  'EXECUTED',
]);

export interface ToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  outputSchema: z.ZodType<TOutput>;
  requiredPermission: PermissionCode;
  riskLevel: ToolRiskLevel;
  requiresApproval: boolean;
}

export const AgentPlanStepSchema = z.object({
  stepIndex: z.number().int().nonnegative(),
  toolName: z.string().min(1),
  description: z.string().min(1),
  input: z.record(z.string(), z.unknown()),
  riskLevel: ToolRiskLevelEnum,
  requiresApproval: z.boolean(),
  idempotencyKey: z.string().min(1),
});
export type AgentPlanStep = z.infer<typeof AgentPlanStepSchema>;

export const AgentPlanSchema = z.object({
  goal: z.string().min(1),
  thought: z.string().min(1),
  steps: z.array(AgentPlanStepSchema),
});
export type AgentPlan = z.infer<typeof AgentPlanSchema>;

export const CreateAgentRunSchema = z.object({
  defer: z.boolean().optional(),
  prompt: z
    .string()
    .trim()
    .min(1, 'Prompt cannot be empty')
    .max(4000, 'Prompt exceeds 4000 characters'),
  projectId: z.string().uuid('Project ID must be a valid UUID').optional(),
  title: z.string().trim().min(1).max(255).optional(),
});
export type CreateAgentRunDto = z.infer<typeof CreateAgentRunSchema>;

export const ApproveActionSchema = z.object({
  approved: z.boolean(),
  rejectionReason: z.string().max(1000).optional(),
});
export type ApproveActionDto = z.infer<typeof ApproveActionSchema>;

export const AgentActionDtoSchema = z.object({
  id: z.string().uuid(),
  agentRunId: z.string().uuid(),
  stepIndex: z.number().int(),
  toolName: z.string(),
  input: z.record(z.string(), z.unknown()),
  output: z.unknown().nullable(),
  status: AgentActionStatusEnum,
  riskLevel: ToolRiskLevelEnum,
  requiresApproval: z.boolean(),
  idempotencyKey: z.string(),
  approvedBy: z.string().uuid().nullable(),
  approvedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  error: z.string().nullable(),
  latencyMs: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentActionDto = z.infer<typeof AgentActionDtoSchema>;

export const AgentRunDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  userId: z.string().uuid(),
  projectId: z.string().uuid().nullable(),
  title: z.string(),
  prompt: z.string(),
  status: AgentRunStatusEnum,
  plan: AgentPlanSchema.nullable(),
  currentStep: z.number().int(),
  totalSteps: z.number().int(),
  totalTokens: z.number().int(),
  estimatedCost: z.number(),
  error: z.string().nullable(),
  actions: z.array(AgentActionDtoSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentRunDto = z.infer<typeof AgentRunDtoSchema>;

export const AgentApprovalDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  agentRunId: z.string().uuid(),
  actionId: z.string().uuid().nullable().optional(),
  toolName: z.string(),
  input: z.record(z.string(), z.unknown()),
  inputHash: z.string(),
  executionMode: z.enum(['DEFERRED', 'MANUAL']).optional(),
  projectId: z.string().uuid().nullable().optional(),
  riskLevel: ToolRiskLevelEnum,
  status: AgentApprovalStatusEnum,
  requestedAt: z.string(),
  approvedBy: z.string().uuid().nullable().optional(),
  approvedAt: z.string().nullable().optional(),
  expiresAt: z.string(),
  rejectionReason: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentApprovalDto = z.infer<typeof AgentApprovalDtoSchema>;

export const ApproveApprovalDtoSchema = z.object({
  rejectionReason: z.string().max(1000).optional(),
});
export type ApproveApprovalDto = z.infer<typeof ApproveApprovalDtoSchema>;

export const ExecuteApprovedActionDtoSchema = z.object({
  input: z.record(z.string(), z.unknown()).optional(),
});
export type ExecuteApprovedActionDto = z.infer<typeof ExecuteApprovedActionDtoSchema>;
