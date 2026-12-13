import type { Operations, Schemas } from '@nexora/api-client';
import type { createSessionApi } from './session-api';
import type { Status } from '@/shared/model';

export const toWireStatus = (status: Status) => (status === 'TO_DO' ? 'TODO' : status);
export type ProjectMemberRole = Schemas['UpsertProjectMemberDto']['role'];
export type PlanContent = Operations['PlanningController_edit']['input']['body']['content'];

export function createProjectApi({ perform }: ReturnType<typeof createSessionApi>) {
  return {
    overview: (projectId: string, signal?: AbortSignal) =>
      perform((api) =>
        api.request('DashboardController_project', { path: { projectId } }, { signal }),
      ),
    members: (projectId: string, signal?: AbortSignal) =>
      perform((api) =>
        api.request('ProjectsController_listMembers', { path: { projectId } }, { signal }),
      ),
    upsertMember: (projectId: string, userId: string, role: ProjectMemberRole) =>
      perform((api) =>
        api.request('ProjectsController_upsertMember', {
          path: { projectId },
          body: { userId, role },
        }),
      ),
    removeMember: (projectId: string, userId: string) =>
      perform((api) =>
        api.request('ProjectsController_removeMember', { path: { projectId, userId } }),
      ),
    archiveTask: (taskId: string, version: number) =>
      perform((api) =>
        api.request('TasksController_archive', { path: { taskId }, body: { version } }),
      ),
    move: (taskId: string, version: number, status: Status) =>
      perform((api) =>
        api.request('TasksController_changeStatus', {
          path: { taskId },
          body: { version, status: toWireStatus(status) },
        }),
      ),
    removeDependency: (taskId: string, dependencyId: string) =>
      perform((api) =>
        api.request('TasksController_removeDependency', { path: { taskId, dependencyId } }),
      ),
    impact: (projectId: string, taskId: string, signal: AbortSignal) =>
      perform(async (api) => {
        const path = { taskId };
        const [impact, upstream, downstream, schedule] = await Promise.all([
          api.request('TasksController_getImpact', { path }, { signal }),
          api.request('TasksController_listDependencies', { path }, { signal }),
          api.request('TasksController_listDependents', { path }, { signal }),
          api
            .request(
              'WorkspaceIntelligenceController_impact',
              { path: { projectId, taskId } },
              { signal },
            )
            .catch((error: unknown) => {
              if (error instanceof Error && 'status' in error && error.status === 403) return null;
              throw error;
            }),
        ]);
        const direct = [
          ...new Map(
            [...upstream.direct, ...downstream.direct].map((edge) => [edge.id, edge]),
          ).values(),
        ];
        return { impact, direct, schedule };
      }),
    submitPlan: (body: Operations['PlanningController_submit']['input']['body']) =>
      perform((api) => api.request('PlanningController_submit', { body })),
    plan: (id: string, signal?: AbortSignal) =>
      perform((api) => api.request('PlanningController_get', { path: { id } }, { signal })),
    regeneratePlan: (id: string, version: number) =>
      perform((api) =>
        api.request('PlanningController_regenerate', { path: { id }, body: { version } }),
      ),
    comparePlans: (id: string, from: number, to: number) =>
      perform((api) =>
        api.request('PlanningController_compare', { path: { id }, query: { from, to } }),
      ),
    editPlan: (id: string, version: number, content: PlanContent) =>
      perform((api) =>
        api.request('PlanningController_edit', { path: { id }, body: { version, content } }),
      ),
    approvePlan: (id: string, version: number) =>
      perform((api) =>
        api.request('PlanningController_approve', { path: { id }, body: { version } }),
      ),
    applyPlan: (id: string, version: number) =>
      perform((api) =>
        api.request('PlanningController_apply', { path: { id }, body: { version } }),
      ),
  };
}
