import type { Operations } from '@nexora/api-client';
import type { Approval, ListParams, Reply, Run } from '@/shared/model';
import { result } from './live-api';
import type { createSessionApi } from './session-api';

export type AgentRun = Operations['AgentsController_getRun']['output'];
export type AgentApproval = Operations['AgentsController_getApproval']['output'];
export type ApprovalDecision = 'approve' | 'reject' | 'execute';
type ApprovalStatus = AgentApproval['status'];
type InsightReview = Operations['WorkspaceIntelligenceController_review']['input']['body'];
type Mitigation = Operations['WorkspaceIntelligenceController_propose']['input']['body'];
export type ProjectIntelligence = Extract<
  Operations['WorkspaceIntelligenceController_get']['output'],
  { revision: number }
>;
export type Insight = ProjectIntelligence['insights'][number];

const page = ({ cursor, limit, q, sort }: ListParams) => ({ cursor, limit, q, sort });
const asRun = (row: AgentRun): Run => ({ ...row, steps: [] });
export const approvalView = (row: AgentApproval): Approval => ({
  id: row.id,
  runId: row.agentRunId,
  tool: row.toolName,
  severity: row.riskLevel,
  status: row.status,
  executed: row.status === 'EXECUTED',
  parameters: row.input,
  expiresAt: row.expiresAt,
  executionMode: row.executionMode,
  inputHash: row.inputHash,
});
export const runActive = (status: AgentRun['status']) =>
  ['QUEUED', 'PLANNING', 'WAITING_FOR_APPROVAL', 'EXECUTING'].includes(status);
const allowedSource = /^\/projects\/[a-f0-9-]+\/(?:activity|board\?task=[a-f0-9-]+)$/i;

export function createAiApi({ perform }: ReturnType<typeof createSessionApi>) {
  return {
    rag: (
      query: string,
      projectId: string | undefined,
      previousQuestions: string[],
      signal: AbortSignal,
    ): Promise<Reply> =>
      perform(async (api) => {
        const response = await api.request(
          'AiController_queryRag',
          {
            body: { query, projectId, previousQuestions },
          },
          { signal },
        );
        return {
          text: response.answer,
          sources: response.citations.flatMap((item) => {
            const links = result(
              item.entityId,
              item.entityType.toUpperCase(),
              item.title,
              item.projectId,
            );
            const href = item.url && allowedSource.test(item.url) ? item.url : '';
            return (
              links.length
                ? links
                : [{ id: item.entityId, type: 'Evidence' as const, title: item.title, href }]
            ).map((link) => ({ ...link, snippet: item.snippet, href: link.href || href }));
          }),
        };
      }),
    runs: (filters: ListParams, signal: AbortSignal) =>
      perform(async (api) => {
        const rows = await api.request(
          'AgentsController_listRuns',
          { query: page(filters) },
          { signal },
        );
        return { items: rows.runs.map(asRun), nextCursor: rows.nextCursor };
      }),
    run: (id: string, signal: AbortSignal) =>
      perform((api) => api.request('AgentsController_getRun', { path: { id } }, { signal })),
    submit: (prompt: string, projectId?: string) =>
      perform((api) =>
        api.request('AgentsController_createRun', { body: { prompt, projectId, defer: true } }),
      ),
    cancel: (id: string) =>
      perform((api) => api.request('AgentsController_cancelRun', { path: { id } })),
    approvals: (filters: ListParams, signal: AbortSignal) =>
      perform(async (api) => {
        const status = filters.status as ApprovalStatus | undefined;
        const rows = await api.request(
          'AgentsController_listApprovals',
          { query: { ...page(filters), status } },
          { signal },
        );
        return { items: rows.approvals.map(approvalView), nextCursor: rows.nextCursor };
      }),
    approval: (id: string, signal: AbortSignal) =>
      perform((api) => api.request('AgentsController_getApproval', { path: { id } }, { signal })),
    decide: (id: string, action: ApprovalDecision, expectedHash: string, reason: string) =>
      perform(async (api) => {
        const path = { id };
        const current = await api.request('AgentsController_getApproval', { path });
        if (current.inputHash !== expectedHash || Date.parse(current.expiresAt) <= Date.now())
          throw new Error('This approval changed or expired. Review the latest request.');
        if (action === 'execute') {
          if (current.status !== 'APPROVED' || current.executionMode !== 'MANUAL')
            throw new Error('This approval is unavailable for manual execution.');
          return api.request('AgentsController_executeApproval', { path, body: {} });
        }
        if (current.status !== 'PENDING') throw new Error('A decision has already been recorded.');
        return action === 'approve'
          ? api.request('AgentsController_approve', { path })
          : api.request('AgentsController_reject', {
              path,
              body: { reason: reason.trim() || undefined },
            });
      }),
    audit: (signal: AbortSignal) =>
      perform((api) => api.request('AuditController_list', { query: { limit: 100 } }, { signal })),
    budget: (signal: AbortSignal) =>
      perform((api) => api.request('AiController_getTenantBudget', {}, { signal })),
    saveBudget: (body: Operations['AiController_updateTenantBudget']['input']['body']) =>
      perform((api) => api.request('AiController_updateTenantBudget', { body })),
    intelligence: (projectId: string, signal: AbortSignal) =>
      perform((api) =>
        api.request('WorkspaceIntelligenceController_get', { path: { projectId } }, { signal }),
      ),
    project: (projectId: string, signal: AbortSignal) =>
      perform((api) =>
        api.request('DashboardController_project', { path: { projectId } }, { signal }),
      ),
    impact: (projectId: string, taskId: string, signal: AbortSignal) =>
      perform((api) =>
        api.request(
          'WorkspaceIntelligenceController_impact',
          { path: { projectId, taskId } },
          { signal },
        ),
      ),
    review: (projectId: string, id: string, body: InsightReview) =>
      perform((api) =>
        api.request('WorkspaceIntelligenceController_review', { path: { projectId, id }, body }),
      ),
    mitigate: (projectId: string, id: string, body: Mitigation) =>
      perform((api) =>
        api.request('WorkspaceIntelligenceController_propose', { path: { projectId, id }, body }),
      ),
  };
}
