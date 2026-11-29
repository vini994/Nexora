import type { ActorContext, PermissionCode, TenantContext, ToolRiskLevel } from '@nexora/contracts';
import type { z } from 'zod';

export interface ToolContext {
  actor: ActorContext;
  tenant: TenantContext;
  runId: string;
  stepIndex: number;
  idempotencyKey: string;
}

export interface AgentTool<TInput = Record<string, unknown>, TOutput = unknown> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<TInput>;
  readonly outputSchema: z.ZodType<TOutput>;
  readonly requiredPermission: PermissionCode;
  readonly riskLevel: ToolRiskLevel;
  readonly requiresApproval: boolean;

  execute(input: TInput, ctx: ToolContext): Promise<TOutput>;
}
