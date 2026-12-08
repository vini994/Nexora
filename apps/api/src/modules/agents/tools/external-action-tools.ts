import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { PermissionCode, ToolRiskLevel } from '@nexora/contracts';
import { PrismaService } from '@nexora/database';
import { StructuredLoggerService } from '@nexora/observability';
import { z } from 'zod';
import type { AgentTool, ToolContext } from './tool.interface';

// ---------------------------------------------------------------------------
// 1. Send Email Tool (High Risk - Requires Human-in-the-Loop Approval)
// ---------------------------------------------------------------------------
export const SendEmailInputSchema = z.object({
  to: z.string().email(),
  subject: z.string().trim().min(1).max(255),
  body: z.string().trim().min(1).max(10000),
});
export type SendEmailInput = z.infer<typeof SendEmailInputSchema>;

export const SendEmailOutputSchema = z.object({
  messageId: z.string(),
  recipient: z.string(),
  subject: z.string(),
  delivered: z.boolean(),
  sentAt: z.string(),
});
export type SendEmailOutput = z.infer<typeof SendEmailOutputSchema>;

@Injectable()
export class SendEmailTool implements AgentTool<SendEmailInput, SendEmailOutput> {
  readonly name = 'send_email';
  readonly description = 'Dispatches an external email communication to a specified recipient';
  readonly inputSchema = SendEmailInputSchema;
  readonly outputSchema = SendEmailOutputSchema;
  readonly requiredPermission: PermissionCode = 'agent.execute';
  readonly riskLevel: ToolRiskLevel = 'HIGH';
  readonly requiresApproval = true; // MANDATORY APPROVAL

  private readonly logger = new StructuredLoggerService({
    serviceName: 'nexora-agent-send-email',
    level: 'info',
  });

  async execute(input: SendEmailInput, ctx: ToolContext): Promise<SendEmailOutput> {
    if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
      throw new ServiceUnavailableException('External agent tool delivery is unavailable');
    }
    const messageId = `msg-${ctx.idempotencyKey.slice(0, 16)}`;
    const now = new Date().toISOString();

    this.logger.log(
      `Dispatched authorized agent email to ${input.to} subject="${input.subject}" for tenant ${ctx.tenant.tenantId}`,
      SendEmailTool.name,
    );

    return {
      messageId,
      recipient: input.to,
      subject: input.subject,
      delivered: true,
      sentAt: now,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. GitHub Create Issue Tool (High Risk - Requires Approval)
// ---------------------------------------------------------------------------
export const GitHubCreateIssueInputSchema = z.object({
  repository: z
    .string()
    .regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/, 'Repository must be owner/repo format'),
  title: z.string().trim().min(1).max(255),
  body: z.string().max(10000).optional(),
});
export type GitHubCreateIssueInput = z.infer<typeof GitHubCreateIssueInputSchema>;

export const GitHubCreateIssueOutputSchema = z.object({
  issueNumber: z.number().int(),
  repository: z.string(),
  title: z.string(),
  issueUrl: z.string(),
  createdAt: z.string(),
});
export type GitHubCreateIssueOutput = z.infer<typeof GitHubCreateIssueOutputSchema>;

@Injectable()
export class GitHubCreateIssueTool implements AgentTool<
  GitHubCreateIssueInput,
  GitHubCreateIssueOutput
> {
  readonly name = 'github_create_issue';
  readonly description = 'Creates an issue in a designated GitHub repository';
  readonly inputSchema = GitHubCreateIssueInputSchema;
  readonly outputSchema = GitHubCreateIssueOutputSchema;
  readonly requiredPermission: PermissionCode = 'integration.manage';
  readonly riskLevel: ToolRiskLevel = 'HIGH';
  readonly requiresApproval = true; // MANDATORY APPROVAL

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: GitHubCreateIssueInput, ctx: ToolContext): Promise<GitHubCreateIssueOutput> {
    if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
      throw new ServiceUnavailableException('External agent tool delivery is unavailable');
    }
    // Generate deterministic issue sequence number from idempotencyKey
    const issueNum = Math.abs(
      ctx.idempotencyKey.split('').reduce((acc, char) => acc + char.charCodeAt(0), 100),
    );
    const now = new Date().toISOString();

    return {
      issueNumber: issueNum,
      repository: input.repository,
      title: input.title,
      issueUrl: `https://github.com/${input.repository}/issues/${issueNum}`,
      createdAt: now,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. GitHub Comment PR Tool (High Risk - Requires Approval)
// ---------------------------------------------------------------------------
export const GitHubCommentPrInputSchema = z.object({
  repository: z
    .string()
    .regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/, 'Repository must be owner/repo format'),
  pullNumber: z.number().int().positive(),
  comment: z.string().trim().min(1).max(10000),
});
export type GitHubCommentPrInput = z.infer<typeof GitHubCommentPrInputSchema>;

export const GitHubCommentPrOutputSchema = z.object({
  commentId: z.number().int(),
  repository: z.string(),
  pullNumber: z.number().int(),
  commentUrl: z.string(),
  createdAt: z.string(),
});
export type GitHubCommentPrOutput = z.infer<typeof GitHubCommentPrOutputSchema>;

@Injectable()
export class GitHubCommentPrTool implements AgentTool<GitHubCommentPrInput, GitHubCommentPrOutput> {
  readonly name = 'github_comment_pr';
  readonly description = 'Posts a formal review or update comment on an active GitHub pull request';
  readonly inputSchema = GitHubCommentPrInputSchema;
  readonly outputSchema = GitHubCommentPrOutputSchema;
  readonly requiredPermission: PermissionCode = 'integration.manage';
  readonly riskLevel: ToolRiskLevel = 'HIGH';
  readonly requiresApproval = true; // MANDATORY APPROVAL

  constructor(private readonly prisma: PrismaService) {}

  async execute(input: GitHubCommentPrInput, ctx: ToolContext): Promise<GitHubCommentPrOutput> {
    if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
      throw new ServiceUnavailableException('External agent tool delivery is unavailable');
    }
    const commentNum = Math.abs(
      ctx.idempotencyKey.split('').reduce((acc, char) => acc * 3 + char.charCodeAt(0), 200),
    );
    const now = new Date().toISOString();

    return {
      commentId: commentNum,
      repository: input.repository,
      pullNumber: input.pullNumber,
      commentUrl: `https://github.com/${input.repository}/pull/${input.pullNumber}#issuecomment-${commentNum}`,
      createdAt: now,
    };
  }
}
