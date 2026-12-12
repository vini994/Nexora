import * as M from '@/shared/model';
import { createStore, makeUser } from './fixtures';

import { ApiError } from '@/client/errors';
type DemoBody = {
  email: string;
  password: string;
  name: string;
  tenantId: string;
  projectId: string;
  id: string;
  role: M.Role;
  description?: string;
  dueAt?: string;
  version: number;
  title: string;
  severity?: M.Severity;
  status?: M.Status;
  assigneeId?: string;
  from: string;
  taskId: string;
  text: string;
  mentionedUserIds?: string[];
  recordingUrl: string;
  date?: string;
  size: number;
  contentType?: string;
  prompt: string;
  amount: string;
  currency: string;
  action: string;
  emailEnabled?: boolean;
};
type Validation = ApiError['validation'][number];
type Opt = { method?: string; body?: unknown; params?: M.ListParams; signal?: AbortSignal };
let session: M.Session | null = null;
let mockUser: M.User | null = makeUser();
let refreshJob: Promise<M.Session> | null = null;
const stores = new Map<string, ReturnType<typeof createStore>>();
const events = new EventTarget();
const id = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const fail = (
  code: string,
  message: string,
  status = 400,
  validation: Validation[] = [],
): never => {
  throw new ApiError(code, message, id('req'), status, validation);
};
const missing = () => fail('NOT_FOUND', 'This item is not available in your workspace.', 404);
const get = <T extends { id: string }>(rows: T[], key: string) =>
  rows.find((x) => x.id === key) ?? missing();
const put = <T extends { id: string }>(rows: T[], row: T) => {
  const i = rows.findIndex((x) => x.id === row.id);
  if (i < 0) rows.unshift(row);
  else rows.splice(i, 1, row);
  return row;
};
const sendEvent = (path: string, version?: number) =>
  events.dispatchEvent(
    new CustomEvent('workspace.event', {
      detail: { id: id('evt'), path, resourceVersion: version },
    }),
  );
const newSession = (user: M.User) => ({
  user,
  token: id('demo'),
  expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
});
const page = <T>(
  rows: T[],
  p: M.ListParams = {},
  label = (x: T) => JSON.stringify(x),
): M.Page<T> => {
  const all = rows.filter((x) => !p.q || label(x).toLowerCase().includes(p.q.toLowerCase()));
  if (p.sort === 'oldest') all.reverse();
  const limit = Math.min(50, Math.max(1, Number(p.limit) || 20));
  const fingerprint = encodeURIComponent(
    JSON.stringify(
      Object.entries(p)
        .filter(([k]) => k !== 'cursor')
        .sort(),
    ),
  );
  const start = p.cursor ? Number(p.cursor.split(':')[0]) : 0;
  if (
    p.cursor &&
    (!Number.isInteger(start) ||
      start < 0 ||
      start >= all.length ||
      p.cursor.split(':')[1] !== fingerprint)
  )
    fail('INVALID_CURSOR', 'The list changed. Start again.');
  return {
    items: all.slice(start, start + limit),
    nextCursor: start + limit < all.length ? `${start + limit}:${fingerprint}` : null,
  };
};
function mock(path: string, { method = 'GET', body, params: p = {} }: Opt): unknown {
  // Routes below receive only view-model fields from the local demo adapter.
  const b = (body ?? {}) as DemoBody;
  const parts = path.split('/').slice(1);
  const [first, key = '', sub = ''] = parts;
  if (path === '/auth/refresh')
    return mockUser ? newSession(mockUser) : fail('INVALID_SESSION', 'Please sign in.', 401);
  if (path === '/auth/login' || path === '/auth/register') {
    const validation: Validation[] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email ?? ''))
      validation.push({ field: 'email', message: 'Enter a valid email address.' });
    if (!b.password || b.password.length < 8)
      validation.push({ field: 'password', message: 'Use at least 8 characters.' });
    if (path.endsWith('register') && !b.name?.trim())
      validation.push({ field: 'name', message: 'Enter your name.' });
    if (validation.length)
      fail('VALIDATION_ERROR', 'Check the highlighted fields.', 422, validation);
    if (b.email.startsWith('locked@')) fail('ACCOUNT_LOCKED', 'This account is locked.', 423);
    if (b.password === 'invalid-password')
      fail('INVALID_CREDENTIALS', 'Email or password is incorrect.', 401);
    mockUser = makeUser('studio', b.name?.trim() || 'Alex Morgan', b.email);
    return newSession(mockUser);
  }
  if (path === '/auth/logout') {
    mockUser = null;
    stores.clear();
    return null;
  }
  const user = mockUser ?? fail('INVALID_SESSION', 'Please sign in.', 401);
  if (path === '/auth/switch-tenant') {
    if (!user.tenants.some((t) => t.id === b.tenantId)) missing();
    mockUser = makeUser(b.tenantId, user.name, user.email);
    return newSession(mockUser);
  }
  const s = stores.get(user.tenantId) ?? createStore(user.tenantId === 'studio');
  stores.set(user.tenantId, s);
  const need = (perm: M.Permission) => {
    if (!user.permissions.includes(perm))
      fail('FORBIDDEN', 'You do not have permission to access this.', 403);
  };
  const write = (value: unknown, version?: number) => {
    sendEvent(path, version);
    return value;
  };
  const projectTasks = (pid: unknown) => s.tasks.filter((t) => !pid || t.projectId === pid);
  const byTask = (rows: M.Task[]) =>
    rows.filter(
      (t) =>
        (!p.projectId || t.projectId === p.projectId) &&
        (!p.status || t.status === p.status) &&
        (!p.assigneeId || t.assigneeId === p.assigneeId) &&
        (!p.flag ||
          (p.flag === 'overdue'
            ? M.overdue(t)
            : p.flag === 'risk'
              ? M.highRisk(t)
              : t.status === 'BLOCKED')),
    );
  const dashboard = (pid?: string): M.Dashboard => {
    const projects = s.projects.filter((x) => (pid ? x.id === pid : !x.archived));
    const tasks = s.tasks.filter((t) => projects.some((x) => x.id === t.projectId));
    const riskCount = tasks.filter(M.highRisk).length;
    return {
      health: tasks.length
        ? Math.max(0, 100 - riskCount * 5 - tasks.filter(M.overdue).length)
        : null,
      brief:
        tasks.length && user.permissions.includes('ai.query')
          ? {
              text: `${riskCount} ${riskCount === 1 ? 'task is' : 'tasks are'} at high risk across ${projects.length} active ${projects.length === 1 ? 'project' : 'projects'}. ${tasks.filter((t) => t.status === 'BLOCKED').length ? 'Review the blockers before your next milestone.' : 'There are no blocked tasks right now.'}`,
              expiresAt: M.relativeISO(1),
            }
          : null,
      projects,
      tasks,
      meetings: s.meetings.filter((m) => !pid || m.projectId === pid),
      activity: s.activity.filter((a) => !pid || a.projectId === pid),
      pendingApprovals: user.permissions.includes('agent.approve')
        ? s.approvals.filter((a) => a.status === 'PENDING').length
        : 0,
    };
  };
  if (path === '/users/me') return user;
  if (path === '/dashboards/tenant') return dashboard();
  if (path === '/dashboards/work')
    return { ...dashboard(), tasks: s.tasks.filter((t) => t.assigneeId === user.id) };
  if (path === '/dashboards/projects') return dashboard();
  if (first === 'dashboards' && key === 'projects') {
    get(s.projects, sub);
    if (parts[3] === 'graph')
      return p.kind === 'edges'
        ? page(
            s.edges.filter((e) => projectTasks(sub).some((t) => t.id === e.from)),
            p,
          )
        : page(projectTasks(sub), p);
    return dashboard(sub);
  }
  if (first === 'projects') {
    if (!key && method === 'GET')
      return page(
        s.projects.filter((x) => {
          const tasks = projectTasks(x.id);
          return (
            x.archived === Boolean(p.archived) &&
            (!p.status ||
              (tasks.some(M.highRisk) && tasks.some((t) => t.status === 'BLOCKED')
                ? 'At risk'
                : 'On track') === p.status)
          );
        }),
        p,
        (x) => x.name + ' ' + x.description,
      );
    if (key && method === 'GET') return get(s.projects, key);
    need('project.write');
    if (key) {
      const project = get(s.projects, key);
      return write(put(s.projects, { ...project, ...b, status: project.status, id: key }));
    }
    if (!b.name?.trim())
      fail('VALIDATION_ERROR', 'Enter a project name.', 422, [
        { field: 'name', message: 'Project name is required.' },
      ]);
    return write(
      put(s.projects, {
        id: id('project'),
        name: b.name,
        description: b.description ?? '',
        icon: 'layers',
        color: 'violet',
        archived: false,
        memberIds: [user.id],
        dueAt: b.dueAt || M.relativeISO(14),
      }),
    );
  }
  if (first === 'tasks' || path === '/work/tasks') {
    if (sub === 'impact') {
      get(s.tasks, key);
      const downstream = new Set<string>(),
        order: string[] = [];
      const visit = (from: string) => {
        s.edges
          .filter((e) => e.from === from)
          .forEach((e) => {
            if (!downstream.has(e.to)) {
              downstream.add(e.to);
              visit(e.to);
            }
          });
        if (from !== key) order.unshift(from);
      };
      visit(key);
      return {
        blockers: s.edges.filter((e) => e.to === key).map((e) => get(s.tasks, e.from)),
        blocks: s.edges.filter((e) => e.from === key).map((e) => get(s.tasks, e.to)),
        downstream: order.map((k) => get(s.tasks, k)),
      };
    }
    if (sub === 'dependencies') {
      get(s.tasks, key);
      if (method === 'GET') return s.edges.filter((e) => e.from === key || e.to === key);
      need('task.write');
      const from = get(s.tasks, b.from),
        to = get(s.tasks, key);
      if (from.projectId !== to.projectId)
        fail('VALIDATION_ERROR', 'Choose tasks in the same project.');
      const visit = (node: string): boolean =>
        node === from.id || s.edges.some((e) => e.from === node && visit(e.to));
      if (visit(to.id)) fail('DEPENDENCY_CYCLE', 'This dependency would create a cycle.');
      return write(
        put(
          s.edges,
          s.edges.find((e) => e.from === from.id && e.to === to.id) ?? {
            id: id('edge'),
            from: from.id,
            to: to.id,
          },
        ),
      );
    }
    if (method === 'GET')
      return first === 'work' || !key
        ? page(
            byTask(first === 'work' ? s.tasks.filter((t) => t.assigneeId === user.id) : s.tasks),
            p,
            (t) => t.title + ' ' + t.id,
          )
        : get(s.tasks, key);
    need('task.write');
    if (key) {
      const task = get(s.tasks, key);
      if (b.version !== task.version) fail('VERSION_CONFLICT', 'Updated by someone else', 409);
      return write(
        put(s.tasks, { ...task, ...b, id: key, version: task.version + 1 }),
        task.version + 1,
      );
    }
    get(s.projects, b.projectId);
    return write(
      put(s.tasks, {
        id: id('NX'),
        projectId: b.projectId,
        title: b.title,
        description: b.description ?? '',
        status: b.status ?? 'TO_DO',
        severity: b.severity ?? 'LOW',
        assigneeId: b.assigneeId ?? user.id,
        dueAt: b.dueAt || M.relativeISO(5),
        version: 1,
      }),
    );
  }
  if (first === 'comments') {
    if (method === 'GET')
      return page(
        s.comments.filter((c) => c.taskId === p.taskId),
        p,
      );
    need('task.write');
    get(s.tasks, b.taskId);
    return write(
      put(s.comments, {
        id: id('comment'),
        taskId: b.taskId,
        text: b.text,
        mentionedUserIds: b.mentionedUserIds ?? [],
        author: user.name,
        createdAt: new Date().toISOString(),
      }),
    );
  }
  if (first === 'activities' || first === 'audit-logs' || path === '/notifications') {
    if (first === 'audit-logs') need('admin');
    if (method === 'PATCH') {
      s.activity.forEach((a) => (a.unread = false));
      return write(null);
    }
    return page(
      s.activity.filter(
        (a) => (!p.projectId || a.projectId === p.projectId) && (!p.type || a.type === p.type),
      ),
      p,
    );
  }
  if (first === 'meetings') {
    if (method === 'GET')
      return key
        ? get(s.meetings, key)
        : page(
            s.meetings.filter((m) => !p.projectId || m.projectId === p.projectId),
            p,
            (m) => m.title,
          );
    need('task.write');
    if (!/^https?:\/\//.test(b.recordingUrl ?? ''))
      fail('VALIDATION_ERROR', 'Check the recording URL.', 422, [
        { field: 'recordingUrl', message: 'Enter an HTTP or HTTPS URL.' },
      ]);
    const row: M.Meeting = {
      id: id('meeting'),
      title: b.title,
      projectId: b.projectId,
      recordingUrl: b.recordingUrl,
      date: b.date || new Date().toISOString(),
      status: 'PENDING',
      transcript: [],
      decisions: [],
      risks: [],
      actions: [],
    };
    setTimeout(() => {
      row.status = 'PROCESSING';
      sendEvent(`/meetings/${row.id}`);
    }, 1500);
    setTimeout(() => {
      row.status = 'FAILED';
      sendEvent(`/meetings/${row.id}`);
    }, 6500);
    return write(put(s.meetings, row));
  }
  if (first === 'documents') {
    if (key === 'upload-url') {
      need('document.upload');
      const doc = put(s.docs, {
        id: id('doc'),
        title: b.title,
        projectId: b.projectId,
        size: b.size,
        status: 'AWAITING_UPLOAD',
        chunks: [],
        createdAt: new Date().toISOString(),
      });
      s.uploads.set(doc.id, {});
      return {
        id: doc.id,
        url: `mock-upload:${doc.id}`,
        headers: {
          'Content-Type': b.contentType || 'application/octet-stream',
          'If-None-Match': '*',
        },
      };
    }
    if (!key)
      return page(
        s.docs.filter(
          (d) => d.status !== 'AWAITING_UPLOAD' && (!p.projectId || d.projectId === p.projectId),
        ),
        p,
        (d) => d.title,
      );
    const doc = get(s.docs, key);
    if (sub === 'confirm') {
      need('document.upload');
      const upload = s.uploads.get(key);
      if (!upload?.file) fail('UPLOAD_MISSING', 'The file has not been uploaded.');
      s.uploads.set(key, { ...upload, confirmed: Date.now() });
      doc.status = 'SCANNING';
      return write(doc);
    }
    const upload = s.uploads.get(key);
    if (upload?.confirmed) {
      const age = Date.now() - upload.confirmed;
      if (age > 3000) doc.status = 'READY';
      else if (age > 1000) doc.status = 'PROCESSING';
    }
    if (sub === 'download-url') {
      if (doc.status !== 'READY') fail('NOT_READY', 'Document is not ready.');
      return {
        url: URL.createObjectURL(upload?.file ?? new Blob(doc.chunks, { type: 'text/plain' })),
      };
    }
    return doc;
  }
  const search = (q: string, projectId?: string, type?: string): M.SearchResult[] => {
    const rows: M.SearchResult[] = [
      ...s.projects
        .filter((x) => !projectId || x.id === projectId)
        .map((x) => ({
          id: x.id,
          type: 'Project' as const,
          title: x.name,
          href: `/projects/${x.id}`,
        })),
      ...projectTasks(projectId).map((x) => ({
        id: x.id,
        type: 'Task' as const,
        title: x.title,
        href: `/projects/${x.projectId}/board?task=${x.id}`,
      })),
      ...s.meetings
        .filter((x) => !projectId || x.projectId === projectId)
        .map((x) => ({
          id: x.id,
          type: 'Meeting' as const,
          title: x.title,
          href: `/meetings/${x.id}`,
        })),
      ...s.docs
        .filter((x) => x.status === 'READY' && (!projectId || x.projectId === projectId))
        .map((x) => ({
          id: x.id,
          type: 'Document' as const,
          title: x.title,
          href: `/documents/${x.id}`,
        })),
    ];
    const words = q
      .toLowerCase()
      .trim()
      .split(/\W+/)
      .filter((w) => w.length > 2);
    const score = (r: M.SearchResult) =>
      words.filter((w) => `${r.title} ${r.id}`.toLowerCase().includes(w)).length;
    return rows
      .filter((x) => (!type || x.type === type) && (!q.trim() || score(x) > 0))
      .sort((a, b) => score(b) - score(a))
      .slice(0, 12);
  };
  if (first === 'search') return search(String(p.q ?? ''), undefined, p.type as string);
  if (path === '/ai/rag') {
    need('ai.query');
    if (Number(s.budget.amount) <= 0)
      fail('BUDGET_EXCEEDED', 'This workspace has reached its AI budget.', 402);
    const sources = search(b.prompt, b.projectId).slice(0, 3);
    return {
      text: sources.length
        ? `I found ${sources.length} relevant ${sources.length === 1 ? 'source' : 'sources'} in your workspace. Start with ${sources[0]?.title}, then check the linked items for more context.`
        : '',
      sources,
    };
  }
  if (first === 'ai' && key === 'risk-analysis') {
    need('ai.query');
    get(s.projects, sub);
    if (method === 'GET') return s.analyses.get(sub) ?? null;
    const analysis = {
      generatedAt: new Date().toISOString(),
      risks: projectTasks(sub)
        .filter(M.highRisk)
        .map((t) => ({
          id: t.id,
          title: t.title,
          severity: t.severity,
          evidenceId: t.id,
          action: 'Review blockers with the task owner and update the delivery plan.',
        })),
    };
    s.analyses.set(sub, analysis);
    return write(analysis);
  }
  if (first === 'dashboards' && key === 'agents') {
    need(sub === 'runs' ? 'agent.execute' : 'agent.approve');
    return sub === 'runs'
      ? page(s.runs, p)
      : page(
          s.approvals.filter((a) => !p.status || a.status === p.status),
          p,
        );
  }
  if (first === 'agents') {
    if (key === 'approvals') {
      need('agent.approve');
      const a = get(s.approvals, sub),
        run = get(s.runs, a.runId);
      if (b.action === 'execute' && a.status === 'APPROVED' && !a.executed) {
        a.executed = true;
        run.steps.push(`Simulated ${a.tool}`);
        run.status = 'COMPLETED';
      } else if (a.status === 'PENDING' && ['approve', 'reject'].includes(b.action)) {
        a.status = b.action === 'approve' ? 'APPROVED' : 'REJECTED';
        if (a.status === 'REJECTED') run.status = 'CANCELLED';
        run.steps.push(`${a.tool}: ${M.human(a.status)}`);
      } else fail('INVALID_STATE', 'This approval has already changed.', 409);
      return write(a);
    }
    need('agent.execute');
    const run = put(s.runs, {
      id: id('run'),
      prompt: b.prompt,
      status: 'QUEUED',
      createdAt: new Date().toISOString(),
      steps: ['Queued'],
    });
    setTimeout(() => {
      run.status = 'PLANNING';
      run.steps.push('Planning');
      sendEvent('/agents');
    }, 700);
    setTimeout(() => {
      run.status = 'WAITING_FOR_APPROVAL';
      run.steps.push('Tool call proposed');
      put(s.approvals, {
        id: id('approval'),
        runId: run.id,
        tool: 'digest.preview',
        severity: 'LOW',
        status: 'PENDING',
        parameters: { prompt: b.prompt },
      });
      sendEvent('/agents');
    }, 1900);
    return write(run);
  }
  if (path === '/members') {
    if (method === 'GET') return page(s.members, p, (x) => x.name);
    need('admin');
    if (b.id === user.id) fail('FORBIDDEN', 'You cannot change your own role.', 403);
    return write(put(s.members, { ...get(s.members, b.id), role: b.role }));
  }
  if (path === '/notifications/preferences') {
    if (method === 'GET') return s.preferences;
    s.preferences = { ...s.preferences, ...(body as Partial<M.Preferences>) };
    return write(s.preferences);
  }
  if (path === '/notifications/automations') {
    if (method === 'GET') return page(s.automations, p);
    need('admin');
    return write(put(s.automations, { ...b, id: b.id || id('auto') } as unknown as M.Automation));
  }
  if (first === 'integrations') {
    need('admin');
    if (!key) return s.integrations;
    const x = get(s.integrations, key);
    if (sub === 'connect') x.connected = true;
    if (sub === 'sync') x.lastSync = new Date().toISOString();
    if (method === 'DELETE') {
      x.connected = false;
      delete x.lastSync;
    }
    return write(x);
  }
  if (path === '/dashboards/ai/usage') {
    need('ai.query');
    return {
      month: new Date().toISOString().slice(0, 7),
      models: [
        { id: 'Workspace Copilot', tokens: 42850, cost: { amount: '1.32', currency: 'USD' } },
        { id: 'Risk Analysis', tokens: 18240, cost: { amount: '0.65', currency: 'USD' } },
      ],
      budget: user.permissions.includes('ai.manage_budget') ? s.budget : undefined,
    };
  }
  if (path === '/ai/budget') {
    need('ai.manage_budget');
    s.budget = { amount: b.amount, currency: b.currency };
    return write(s.budget);
  }
  if (first === 'auth' && key === 'sessions') {
    if (method === 'GET') return s.sessions;
    if (!get(s.sessions, sub).current) s.sessions = s.sessions.filter((x) => x.id !== sub);
    return write(null);
  }
  return missing();
}

async function request<T>(path: string, opt: Opt = {}): Promise<T> {
  await new Promise<void>((resolve, reject) => {
    if (opt.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(
      () => {
        opt.signal?.removeEventListener('abort', onAbort);
        resolve();
      },
      opt.method && opt.method !== 'GET' ? 240 : 75,
    );
    opt.signal?.addEventListener('abort', onAbort, { once: true });
  });
  return structuredClone(mock(path, opt)) as T;
}
const list = <T>(path: string, p?: M.ListParams, signal?: AbortSignal) =>
  request<M.Page<T>>(path, { params: p, signal });
const read = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });
const mutate = <T>(path: string, body?: unknown, method = 'POST') =>
  request<T>(path, { method, body });
function refresh() {
  if (!refreshJob)
    refreshJob = request<M.Session>('/auth/refresh', { method: 'POST' })
      .then((x) => (session = x))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) {
          session = null;
        }
        throw e;
      })
      .finally(() => {
        refreshJob = null;
      });
  return refreshJob;
}
export const demoApi = {
  refresh,
  me: (s?: AbortSignal) => read<M.User>('/users/me', s),
  login: (body: { email: string; password: string; name?: string }, register = false) =>
    request<M.Session>(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body }).then(
      (x) => (session = x),
    ),
  switchTenant: (tenantId: string) =>
    mutate<M.Session>('/auth/switch-tenant', { tenantId }).then((x) => (session = x)),
  logout: async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
    } finally {
      session = null;
    }
  },
  dashboard: (s?: AbortSignal) => read<M.Dashboard>('/dashboards/tenant', s),
  work: (s?: AbortSignal) => read<M.Dashboard>('/dashboards/work', s),
  projectOverview: (s?: AbortSignal) => read<M.Dashboard>('/dashboards/projects', s),
  projects: (p?: M.ListParams, s?: AbortSignal) => list<M.Project>('/projects', p, s),
  project: (id: string, s?: AbortSignal) => read<M.Project>(`/projects/${id}`, s),
  saveProject: (b: Partial<M.Project>) =>
    mutate<M.Project>(b.id ? `/projects/${b.id}` : '/projects', b, b.id ? 'PATCH' : 'POST'),
  tasks: (p?: M.ListParams, s?: AbortSignal) => list<M.Task>('/tasks', p, s),
  workTasks: (p?: M.ListParams, s?: AbortSignal) => list<M.Task>('/work/tasks', p, s),
  task: (id: string, s?: AbortSignal) => read<M.Task>(`/tasks/${id}`, s),
  saveTask: (b: Partial<M.Task>) =>
    mutate<M.Task>(b.id ? `/tasks/${b.id}` : '/tasks', b, b.id ? 'PATCH' : 'POST'),
  graphNodes: (id: string, p?: M.ListParams, s?: AbortSignal) =>
    list<M.Task>(`/dashboards/projects/${id}/graph`, { ...p, kind: 'nodes' }, s),
  graphEdges: (id: string, p?: M.ListParams, s?: AbortSignal) =>
    list<M.Edge>(`/dashboards/projects/${id}/graph`, { ...p, kind: 'edges' }, s),
  dependency: (id: string, from: string) => mutate<M.Edge>(`/tasks/${id}/dependencies`, { from }),
  impact: (id: string, s?: AbortSignal) =>
    read<{ blockers: M.Task[]; blocks: M.Task[]; downstream: M.Task[] }>(`/tasks/${id}/impact`, s),
  comments: (p?: M.ListParams, s?: AbortSignal) => list<M.Comment>('/comments', p, s),
  comment: (b: Pick<M.Comment, 'taskId' | 'text' | 'mentionedUserIds'>) =>
    mutate<M.Comment>('/comments', b),
  activity: (p?: M.ListParams, s?: AbortSignal) => list<M.Activity>('/activities', p, s),
  audit: (p?: M.ListParams, s?: AbortSignal) => list<M.Activity>('/audit-logs', p, s),
  notifications: (p?: M.ListParams, s?: AbortSignal) => list<M.Activity>('/notifications', p, s),
  markRead: () => mutate('/notifications', {}, 'PATCH'),
  meetings: (p?: M.ListParams, s?: AbortSignal) => list<M.Meeting>('/meetings', p, s),
  meeting: (id: string, s?: AbortSignal) => read<M.Meeting>(`/meetings/${id}`, s),
  createMeeting: (b: Pick<M.Meeting, 'title' | 'projectId' | 'recordingUrl' | 'date'>) =>
    mutate<M.Meeting>('/meetings', b),
  documents: (p?: M.ListParams, s?: AbortSignal) => list<M.Document>('/documents', p, s),
  document: (id: string, s?: AbortSignal) => read<M.Document>(`/documents/${id}`, s),
  download: (id: string) => read<{ url: string }>(`/documents/${id}/download-url`),
  upload: async (file: File, projectId: string, onProgress: (n: number) => void) => {
    const ticket = await mutate<{ id: string; url: string; headers: Record<string, string> }>(
      '/documents/upload-url',
      {
        title: file.name,
        size: file.size,
        contentType: file.type || 'application/octet-stream',
        projectId,
      },
    );
    {
      const store = stores.get(session?.user.tenantId ?? '');
      const entry = store?.uploads.get(ticket.id);
      if (entry) {
        entry.file = file;
        if (file.type.startsWith('text/') || /\.(txt|md|csv)$/i.test(file.name)) {
          const doc = get(store!.docs, ticket.id);
          doc.chunks = (await file.text()).slice(0, 8000).match(/[\s\S]{1,600}/g) ?? [];
        }
      }
      onProgress(100);
    }
    return mutate<M.Document>(`/documents/${ticket.id}/confirm`);
  },
  risk: (id: string, s?: AbortSignal) => read<M.Analysis | null>(`/ai/risk-analysis/${id}`, s),
  runRisk: (id: string) => mutate<M.Analysis>(`/ai/risk-analysis/${id}`),
  rag: (prompt: string, projectId?: string) => mutate<M.Reply>('/ai/rag', { prompt, projectId }),
  search: (q: string, type: string, s?: AbortSignal) =>
    request<M.SearchResult[]>('/search', { params: { q, type }, signal: s }),
  runs: (p?: M.ListParams, s?: AbortSignal) => list<M.Run>('/dashboards/agents/runs', p, s),
  approvals: (p?: M.ListParams, s?: AbortSignal) =>
    list<M.Approval>('/dashboards/agents/approvals', p, s),
  run: (prompt: string) => mutate<M.Run>('/agents', { prompt }),
  decide: (id: string, action: string) => mutate<M.Approval>(`/agents/approvals/${id}`, { action }),
  automations: (p?: M.ListParams, s?: AbortSignal) =>
    list<M.Automation>('/notifications/automations', p, s),
  saveAutomation: (b: Omit<M.Automation, 'id'> & { id?: string }) =>
    mutate<M.Automation>('/notifications/automations', b),
  members: (p?: M.ListParams, s?: AbortSignal) => list<M.Member>('/members', p, s),
  role: (id: string, role: M.Role) => mutate<M.Member>('/members', { id, role }, 'PATCH'),
  integrations: (s?: AbortSignal) => read<M.Integration[]>('/integrations', s),
  integration: (id: string, action: 'connect' | 'sync' | 'disconnect') =>
    mutate<M.Integration>(
      `/integrations/${id}${action === 'disconnect' ? '' : `/${action}`}`,
      undefined,
      action === 'disconnect' ? 'DELETE' : 'POST',
    ),
  preferences: (s?: AbortSignal) => read<M.Preferences>('/notifications/preferences', s),
  savePreferences: (b: M.Preferences) =>
    mutate<M.Preferences>('/notifications/preferences', b, 'PATCH'),
  usage: (s?: AbortSignal) => read<M.Usage>('/dashboards/ai/usage', s),
  budget: (b: M.Money) => mutate<M.Money>('/ai/budget', b, 'PATCH'),
  sessions: (s?: AbortSignal) => read<M.LoginSession[]>('/auth/sessions', s),
  revoke: (id: string) => mutate(`/auth/sessions/${id}`, undefined, 'DELETE'),
};

export function connectDemo(
  auth: { token: string; tenantId: string },
  invalidate: () => void,
  onConnection: (online: boolean) => void,
) {
  const connect = () => {
    if (auth.token && auth.tenantId && navigator.onLine) {
      onConnection(true);
      invalidate();
    }
  };
  const offline = () => onConnection(false);
  const incoming = () => {
    if (navigator.onLine) invalidate();
  };
  const timer = setTimeout(connect, 20);
  window.addEventListener('online', connect);
  window.addEventListener('offline', offline);
  events.addEventListener('workspace.event', incoming);
  return {
    subscribe: () => () => undefined,
    close() {
      clearTimeout(timer);
      window.removeEventListener('online', connect);
      window.removeEventListener('offline', offline);
      events.removeEventListener('workspace.event', incoming);
    },
  };
}
