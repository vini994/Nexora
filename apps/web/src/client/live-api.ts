import type { Operations, Schemas } from '@nexora/api-client';
import type {
  Activity,
  Dashboard,
  Document,
  Edge,
  ListParams,
  Meeting,
  Page,
  Project,
  SearchResult,
  Status,
  Task,
} from '@/shared/model';
import type { demoApi } from '@/demo/demo-api';
import { unavailable } from './errors';
import { type createSessionApi, member } from './session-api';
import { toWireStatus } from './project-api';

type DashboardWire = Operations['DashboardController_tenant']['output'];
type TaskWire =
  | DashboardWire['overdue'][number]
  | Operations['TasksController_list']['output']['items'][number]
  | Operations['TasksController_getById']['output'];
type MeetingWire =
  DashboardWire['meetings'][number] | Operations['MeetingsController_findById']['output'];
type ProjectWire =
  | DashboardWire['projects']['items'][number]
  | Operations['ProjectsController_list']['output']['items'][number];
type Order = NonNullable<Operations['TasksController_list']['input']['query']>['status'];
type DocumentWire = Operations['DocumentsController_getById']['output'];
export type WorkspaceApi = typeof demoApi;

const basePage = (params?: ListParams) => ({
  limit: params?.limit,
  cursor: params?.cursor,
  sort: params?.sort,
  q: params?.q,
});
const text = (value?: string | number | boolean) =>
  typeof value === 'string' && value ? value : undefined;
const page = <T, V>(
  source: { items: T[]; nextCursor?: string | null },
  map: (row: T) => V,
): Page<V> => ({ items: source.items.map(map), nextCursor: source.nextCursor ?? null });

const boardStatus: Record<TaskWire['status'], Status> = {
  TODO: 'TO_DO',
  BACKLOG: 'BACKLOG',
  IN_REVIEW: 'IN_REVIEW',
  CANCELLED: 'CANCELLED',
  DONE: 'DONE',
  BLOCKED: 'BLOCKED',
  IN_PROGRESS: 'IN_PROGRESS',
};
const wireStatus = (value: ListParams[string]): Order =>
  Object.entries(boardStatus).find(([, display]) => display === value)?.[0] as Order;

function projectStatus(value: ListParams[string]): Project['status'] {
  if (
    value === 'PLANNING' ||
    value === 'ACTIVE' ||
    value === 'ON_HOLD' ||
    value === 'COMPLETED' ||
    value === 'ARCHIVED'
  )
    return value;
  return undefined;
}

function taskPriority(value: ListParams[string]): Schemas['CreateTaskDto']['priority'] {
  if (value === 'LOW' || value === 'MEDIUM' || value === 'HIGH' || value === 'URGENT') return value;
  return undefined;
}

function riskAnalysis(row: Operations['AiController_getRiskAnalysis']['output']) {
  return {
    generatedAt: row.analyzedAt,
    risks: row.risks.map((entry, index) => ({
      id: String(index),
      title: entry.risk,
      severity: entry.severity,
      action: entry.recommendedAction,
      confidence: entry.confidence,
      evidence: entry.evidence,
      evidenceId:
        entry.affectedEntities.find((entity) => entity.entityType.toUpperCase() === 'TASK')
          ?.entityId ?? '',
    })),
  };
}

function task(row: TaskWire): Task {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    version: row.version,
    isMilestone: row.isMilestone,
    parentTaskId: row.parentTaskId,
    estimatedHours: 'estimatedHours' in row ? row.estimatedHours : undefined,
    subtasks: 'subtasks' in row ? row.subtasks.map(task) : undefined,
    description: 'description' in row ? (row.description ?? '') : '',
    status: boardStatus[row.status],
    severity: row.priority === 'URGENT' ? 'CRITICAL' : row.priority,
    assigneeId: row.assigneeId ?? '',
    dueAt: ('dueDate' in row ? row.dueDate : row.dueAt) ?? '',
  };
}

function project(row: ProjectWire): Project {
  return {
    id: row.id,
    name: row.name,
    description: 'description' in row ? (row.description ?? '') : '',
    icon: 'layers',
    color: 'violet',
    archived: row.status === 'ARCHIVED',
    status: row.status,
    version: row.version,
    memberIds: [],
    dueAt: '',
    metrics:
      'tasks' in row
        ? {
            total: row.tasks.total,
            done: row.tasks.done,
            risk: row.health ? ['HIGH', 'CRITICAL'].includes(row.health.severity) : undefined,
            riskScore: row.health?.score,
          }
        : undefined,
  };
}

const meetingStatuses: Record<MeetingWire['status'], Meeting['status']> = {
  SCHEDULED: 'PENDING',
  IN_PROGRESS: 'PENDING',
  PROCESSING: 'PROCESSING',
  PROCESSED: 'COMPLETED',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
};

export function meeting(row: MeetingWire): Meeting {
  const detail = 'createdAt' in row ? row : undefined;
  const recordingUrl = detail?.recordingUrl ?? '';
  return {
    id: row.id,
    title: row.title,
    projectId: row.projectId ?? '',
    date: row.scheduledAt ?? '',
    status: meetingStatuses[row.status],
    recordingUrl: /^https:\/\//i.test(recordingUrl) ? recordingUrl : '',
    description: detail?.description ?? '',
    summary: detail?.summary ?? undefined,
    hasManagedRecording: detail?.hasManagedRecording,
    recordingUploadId: detail?.recordingUploadId,
    errorReason: detail?.errorReason,
    actionItems: detail?.actionItems,
    transcript:
      detail?.transcript?.segments?.map(({ speaker, startTime, text }) => ({
        speaker: speaker ?? '',
        time: startTime,
        text,
      })) ?? [],
    decisions:
      detail?.decisions?.map(({ title, description }) =>
        description ? title + ' ? ' + description : title,
      ) ?? [],
    risks:
      detail?.risks?.map(({ title, description, mitigation }) =>
        [title, description, mitigation].filter(Boolean).join(' ? '),
      ) ?? [],
    actions: detail?.actionItems?.map(({ title }) => title) ?? [],
  };
}

const documentStatuses: Record<DocumentWire['status'], Document['status']> = {
  UPLOADING: 'AWAITING_UPLOAD',
  UPLOADED: 'SCANNING',
  PROCESSING: 'PROCESSING',
  PROCESSED: 'READY',
  FAILED: 'FAILED',
};
const document = (row: DocumentWire): Document => ({
  id: row.id,
  projectId: row.projectId,
  title: row.name,
  size: row.sizeBytes,
  status: documentStatuses[row.status],
  chunks: [],
  errorReason: row.errorReason,
  createdAt: row.createdAt,
});
const notification = (
  row:
    | Operations['DashboardController_work']['output']['notifications'][number]
    | Operations['NotificationsController_listNotifications']['output']['items'][number],
): Activity => ({
  id: row.id,
  title: row.title,
  description: row.body,
  createdAt: row.createdAt,
  projectId: row.projectId ?? undefined,
  unread: 'readAt' in row ? row.readAt === null : undefined,
  type: row.type === 'MENTION' ? 'Mention' : row.type,
});
const activity = (
  row: DashboardWire['activity'][number] & { projectId?: string | null },
): Activity => ({
  id: row.id,
  title: row.action,
  description: row.entityType,
  createdAt: row.createdAt,
  projectId: row.projectId ?? (row.entityType === 'PROJECT' ? row.entityId : undefined),
});

function dashboard(rows: DashboardWire): Dashboard {
  return {
    health: null,
    brief: null,
    projects: rows.projects.items.map(project),
    tasks: rows.overdue.map(task),
    overdueCount: rows.taskCounts.overdue,
    meetings: rows.meetings.map(meeting),
    activity: rows.activity.map(activity),
    pendingApprovals: rows.pendingApprovalCount,
    taskCounts: rows.taskCounts,
    highRiskProjects: rows.highRisk?.map(({ id, name }) => ({ id, name })) ?? null,
  };
}

export const searchTypes = {
  Project: 'PROJECT',
  Task: 'TASK',
  Meeting: 'MEETING',
  Document: 'DOCUMENT',
  Comment: 'COMMENT',
  Decision: 'DECISION',
  'Action item': 'ACTION_ITEM',
  'Integration activity': 'INTEGRATION_ACTIVITY',
} as const;
export function result(
  id: string,
  entityType: string,
  title: string,
  projectId?: string | null,
): SearchResult[] {
  const segment = encodeURIComponent(id);
  switch (entityType) {
    case 'PROJECT':
      return [{ id, type: 'Project', title, href: `/projects/${segment}` }];
    case 'TASK':
      return [
        {
          id,
          type: 'Task',
          title,
          href: projectId
            ? `/projects/${encodeURIComponent(projectId)}/board?task=${segment}`
            : `/tasks?task=${segment}`,
        },
      ];
    case 'MEETING':
      return [{ id, type: 'Meeting', title, href: `/meetings/${segment}` }];
    case 'DOCUMENT':
      return [{ id, type: 'Document', title, href: `/documents/${segment}` }];
    default:
      return Object.entries(searchTypes).flatMap(([type, key]) =>
        key === entityType ? [{ id, title, type: type as SearchResult['type'], href: '' }] : [],
      );
  }
}

export function createLiveApi(sessionApi: ReturnType<typeof createSessionApi>): WorkspaceApi {
  const { api: session, perform } = sessionApi;
  return {
    ...session,
    dashboard: (signal) =>
      perform(async (api) =>
        dashboard(await api.request('DashboardController_tenant', {}, { signal })),
      ),
    projectOverview: (signal) =>
      perform(async (api) => ({
        health: null,
        brief: null,
        tasks: [],
        meetings: [],
        activity: [],
        pendingApprovals: 0,
        projects: (await api.request('DashboardController_projects', {}, { signal })).items.map(
          project,
        ),
      })),
    work: (signal) =>
      perform(async (api) => {
        const row = await api.request('DashboardController_work', {}, { signal });
        return {
          health: null,
          brief: null,
          projects: [],
          pendingApprovals: 0,
          tasks: row.tasks.items.map(task),
          meetings: row.meetings.map(meeting),
          activity: row.notifications.map(notification),
          deadlines: row.deadlines.map(task),
          mentions: row.mentions.map(notification),
        };
      }),
    projects: (p, signal) =>
      perform(async (api) => {
        const query = {
          ...basePage(p),
          includeArchived: p?.archived === true,
          status: p?.archived ? ('ARCHIVED' as const) : projectStatus(p?.status),
        };
        return page(await api.request('ProjectsController_list', { query }, { signal }), project);
      }),
    project: (projectId, signal) =>
      perform(async (api) =>
        project(
          await api.request('ProjectsController_getById', { path: { projectId } }, { signal }),
        ),
      ),
    tasks: (p, signal) =>
      perform(async (api) => {
        if (p?.flag === 'overdue') {
          const snapshot = await api.request('DashboardController_tenant', {}, { signal });
          return {
            items: snapshot.overdue
              .map(task)
              .filter(
                (row) =>
                  (!p.projectId || row.projectId === p.projectId) &&
                  (!p.status || row.status === p.status),
              ),
            nextCursor: null,
          };
        }
        const query = {
          ...basePage(p),
          projectId: text(p?.projectId),
          status: wireStatus(p?.status),
          priority: taskPriority(p?.priority),
          assigneeId: text(p?.assigneeId),
          parentTaskId: text(p?.parentTaskId),
        };
        return page(await api.request('TasksController_list', { query }, { signal }), task);
      }),
    workTasks: (p, signal) =>
      perform(async (api) => {
        const query = {
          ...basePage(p),
          projectId: text(p?.projectId),
          status: wireStatus(p?.status),
        };
        return page(await api.request('DashboardController_tasks', { query }, { signal }), task);
      }),
    task: (taskId, signal) =>
      perform(async (api) =>
        task(await api.request('TasksController_getById', { path: { taskId } }, { signal })),
      ),
    graphNodes: (projectId, p, signal) =>
      perform(async (api) => {
        const graph = await api.request(
          'DashboardController_graph',
          {
            path: { projectId },
            query: { ...basePage(p), kind: 'nodes' },
          },
          { signal },
        );
        if (graph.kind !== 'nodes') throw new Error('Unexpected graph response');
        return page(graph, task);
      }),
    graphEdges: (projectId, p, signal) =>
      perform(async (api) => {
        const graph = await api.request(
          'DashboardController_graph',
          {
            path: { projectId },
            query: { ...basePage(p), kind: 'edges' },
          },
          { signal },
        );
        if (graph.kind !== 'edges') throw new Error('Unexpected graph response');
        return page(
          {
            ...graph,
            items: graph.items.filter(
              (edge) => edge.dependencyType === 'BLOCKS' || edge.dependencyType === 'BLOCKED_BY',
            ),
          },
          (edge): Edge => ({
            id: edge.id,
            sourceTaskId: edge.sourceTaskId,
            from: edge.dependencyType === 'BLOCKED_BY' ? edge.targetTaskId : edge.sourceTaskId,
            to: edge.dependencyType === 'BLOCKED_BY' ? edge.sourceTaskId : edge.targetTaskId,
          }),
        );
      }),
    comments: (p, signal) =>
      perform(async (api) => {
        const row = await api.request(
          'CommentsController_list',
          {
            query: { ...basePage(p), entityType: 'TASK', entityId: String(p?.taskId ?? '') },
          },
          { signal },
        );
        return page(row, (comment) => ({
          id: comment.id,
          taskId: comment.entityId,
          author: comment.author?.name ?? '',
          text: comment.content,
          mentionedUserIds: [],
          createdAt: comment.createdAt,
        }));
      }),
    activity: (p, signal) =>
      perform(async (api) =>
        page(
          await api.request(
            'ActivityController_list',
            {
              query: {
                limit: p?.limit,
                cursor: p?.cursor,
                projectId: text(p?.projectId),
                entityType: p?.taskId ? 'TASK' : undefined,
                entityId: text(p?.taskId),
              },
            },
            { signal },
          ),
          activity,
        ),
      ),
    notifications: (p, signal) =>
      perform(async (api) =>
        page(
          await api.request(
            'NotificationsController_listNotifications',
            {
              query: { ...basePage(p), unreadOnly: p?.unreadOnly },
            },
            { signal },
          ),
          notification,
        ),
      ),
    markRead: () => perform((api) => api.request('NotificationsController_markAllAsRead')),
    meetings: (p, signal) =>
      perform(async (api) =>
        page(
          await api.request(
            'MeetingsController_list',
            {
              query: { ...basePage(p), projectId: text(p?.projectId) },
            },
            { signal },
          ),
          meeting,
        ),
      ),
    meeting: (id, signal) =>
      perform(async (api) =>
        meeting(await api.request('MeetingsController_findById', { path: { id } }, { signal })),
      ),
    documents: (p, signal) =>
      perform(async (api) =>
        page(
          await api.request(
            'DocumentsController_list',
            {
              query: { ...basePage(p), projectId: text(p?.projectId) },
            },
            { signal },
          ),
          document,
        ),
      ),
    document: (id, signal) =>
      perform(async (api) => {
        const path = { id };
        const row = document(
          await api.request('DocumentsController_getById', { path }, { signal }),
        );
        return row;
      }),
    download: (id) =>
      perform(async (api) => {
        const { downloadUrl: url } = await api.request('DocumentsController_getDownloadUrl', {
          path: { id },
        });
        if (!['https:', 'http:'].includes(new URL(url).protocol))
          throw new Error('Invalid download URL');
        return { url };
      }),
    search: unavailable,
    rag: (query, projectId) =>
      perform(async (api) => {
        const row = await api.request('AiController_queryRag', { body: { query, projectId } });
        return {
          text: row.answer,
          sources: row.citations.flatMap((source) =>
            result(source.entityId, source.entityType, source.title),
          ),
        };
      }),
    members: (p, signal) =>
      perform(async (api) => ({
        items: (await api.request('MembershipsController_list', {}, { signal }))
          .filter(
            (row) =>
              row.status === 'ACTIVE' &&
              (!p?.q || row.user.name.toLowerCase().includes(p.q.toLowerCase())),
          )
          .map((row) => ({ ...member(row.userId, row.user.name, row.role), membershipId: row.id })),
        nextCursor: null,
      })),
    usage: (signal) =>
      perform(async (api) => {
        const row = await api.request('DashboardController_usage', {}, { signal });
        return {
          month: row.from.slice(0, 7),
          models: row.byModel.map((item) => ({
            id: item.model,
            tokens: item.tokens,
            cost: item.estimatedCost,
          })),
        };
      }),
    saveProject: (patch) =>
      perform(async (api) => {
        if (!patch.id) {
          if (!patch.name?.trim()) throw new Error('Enter a project name.');
          return project(
            await api.request('ProjectsController_create', {
              body: {
                name: patch.name.trim(),
                description: patch.description,
                status: patch.status,
              },
            }),
          );
        }
        const version = patch.version;
        if (!version) throw new Error('Reload the project before saving.');
        const path = { projectId: patch.id };
        if (patch.archived !== undefined) {
          const operation = patch.archived
            ? 'ProjectsController_archive'
            : 'ProjectsController_restore';
          return project(await api.request(operation, { path, body: { version } }));
        }
        return project(
          await api.request('ProjectsController_update', {
            path,
            body: {
              version,
              name: patch.name?.trim(),
              description: patch.description,
              status: patch.status,
            },
          }),
        );
      }),
    saveTask: (patch) =>
      perform(async (api) => {
        const status = patch.status ? toWireStatus(patch.status) : undefined;
        const priority = patch.severity === 'CRITICAL' ? 'URGENT' : patch.severity;
        if (!patch.id) {
          if (!patch.projectId || !patch.title?.trim())
            throw new Error('A project and task title are required.');
          return task(
            await api.request('TasksController_create', {
              body: {
                projectId: patch.projectId,
                title: patch.title.trim(),
                description: patch.description,
                status,
                priority,
                assigneeId: patch.assigneeId || undefined,
                dueDate: patch.dueAt || undefined,
                parentTaskId: patch.parentTaskId ?? undefined,
                isMilestone: patch.isMilestone,
                estimatedHours: patch.estimatedHours ?? undefined,
              },
            }),
          );
        }
        const version = patch.version;
        if (!version) throw new Error('Reload the task before saving.');
        return task(
          await api.request('TasksController_update', {
            path: { taskId: patch.id },
            body: {
              version,
              title: patch.title?.trim(),
              description: patch.description,
              status,
              priority,
              assigneeId: patch.assigneeId === '' ? null : patch.assigneeId,
              dueDate: patch.dueAt === '' ? null : patch.dueAt,
              estimatedHours: patch.estimatedHours ?? undefined,
            },
          }),
        );
      }),
    dependency: (dependent, blocker) =>
      perform(async (api) => {
        const edge = await api.request('TasksController_createDependency', {
          path: { taskId: blocker },
          body: { targetTaskId: dependent, dependencyType: 'BLOCKS' },
        });
        return {
          id: edge.id,
          from: edge.sourceTaskId,
          to: edge.targetTaskId,
          sourceTaskId: edge.sourceTaskId,
        };
      }),
    impact: unavailable,
    comment: (input) =>
      perform(async (api) => {
        const row = await api.request('CommentsController_create', {
          body: {
            entityType: 'TASK',
            entityId: input.taskId,
            content: input.text,
            mentionedUserIds: input.mentionedUserIds,
          },
        });
        return {
          id: row.id,
          taskId: row.entityId,
          author: row.author?.name ?? '',
          text: row.content,
          mentionedUserIds: input.mentionedUserIds,
          createdAt: row.createdAt,
        };
      }),
    audit: unavailable,
    createMeeting: unavailable,
    upload: unavailable,
    risk: (projectId, signal) =>
      perform(async (api) =>
        riskAnalysis(
          await api.request('AiController_getRiskAnalysis', { path: { projectId } }, { signal }),
        ),
      ),
    runRisk: (projectId) =>
      perform(async (api) =>
        riskAnalysis(
          await api.request('AiController_triggerRiskAnalysis', { path: { projectId }, body: {} }),
        ),
      ),
    runs: unavailable,
    approvals: unavailable,
    run: unavailable,
    decide: unavailable,
    automations: unavailable,
    saveAutomation: unavailable,
    role: (membershipId, role) =>
      perform(async (api) => {
        const updated = await api.request('MembershipsController_updateRole', {
          path: { membershipId },
          body: { role },
        });
        return member(updated.id, '', updated.role);
      }),
    integrations: unavailable,
    integration: unavailable,
    preferences: unavailable,
    savePreferences: unavailable,
    budget: unavailable,
  };
}
