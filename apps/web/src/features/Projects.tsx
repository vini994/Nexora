import { Intelligence } from './Intelligence';
import { Comments } from './Collaboration';
import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Columns3,
  GitBranch,
  List,
  Plus,
  Search,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError, isMock, projectApi } from '@/client/runtime';
import { member } from '@/client/session-api';
import { ProjectMembers, ProjectOverview, LiveImpact } from './ProjectTools';
import { ProjectIcon, projectStats } from './Dashboard';
import {
  type Project,
  type Task,
  type Status,
  type Severity,
  dateLabel,
  stamp,
  human,
  statuses,
  overdue,
} from '@/shared/model';
import { formText } from '@/shared/forms';
import { usePage, useRead, useRefresh, useScope, useWorkspace } from '@/shared/state';
import {
  AvatarStack,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  NoAccess,
  PageTitle,
  SectionTitle,
  SeverityPill,
  Skeleton,
} from '@/shared/ui';
import { Guard, More } from '@/shared/query-states';
import { DocumentLibrary } from './Library';

const liveStatuses: Status[] = ['BACKLOG', ...statuses, 'IN_REVIEW', 'CANCELLED'];

export function Projects() {
  const { has } = useWorkspace(),
    [params, setParams] = useSearchParams(),
    [q, setQ] = useState(''),
    [archived, setArchived] = useState(false),
    [status, setStatus] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const rows = usePage(
      'projects',
      api.projects,
      { archived, q, status, sort },
      true,
      isMock ? undefined : 15000,
    ),
    overview = useRead('project-overview', api.projectOverview);
  const members = useRead('members-all', (s) => api.members({ limit: 50 }, s));
  const data = rows.items;
  const create = () => setParams({ create: '1' });
  if (!has('project.read') || !has('task.read')) return <NoAccess />;
  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE / PROJECTS"
        title="Projects"
        description="Track the work moving your team forward."
        action={
          has(isMock ? 'project.write' : 'project.create') && (
            <>
              <Button onClick={create}>
                <Plus size={18} /> Create project
              </Button>
              {!isMock && has('task.create') && has('task.update') && (
                <Link className="button button-secondary" to="/project-plans">
                  Plan a project
                </Link>
              )}
            </>
          )
        }
      />
      <div className="toolbar">
        <div className="input-icon">
          <Search size={17} />
          <input
            aria-label="Search projects"
            placeholder="Search projects…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select
          aria-label="Project status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {isMock ? (
            <>
              <option>On track</option>
              <option>At risk</option>
            </>
          ) : (
            ['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED'].map((value) => (
              <option key={value} value={value}>
                {human(value)}
              </option>
            ))
          )}
        </select>
        {!isMock && (
          <select
            aria-label="Project order"
            value={sort}
            onChange={(event) => setSort(event.target.value === 'oldest' ? 'oldest' : 'newest')}
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
          </select>
        )}
        <Button variant="secondary" aria-pressed={archived} onClick={() => setArchived(!archived)}>
          <Archive size={16} /> {archived ? 'Archived' : 'Active projects'}
        </Button>
      </div>
      <Guard query={rows}>
        {!data.length ? (
          <Card>
            <EmptyState
              title={
                q || status
                  ? 'No matching projects'
                  : archived
                    ? 'No archived projects'
                    : 'Create your first project'
              }
              action={
                q || status || archived ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setQ('');
                      setStatus('');
                      setArchived(false);
                    }}
                  >
                    Reset filters
                  </Button>
                ) : has(isMock ? 'project.write' : 'project.create') ? (
                  <Button onClick={create}>Create project</Button>
                ) : (
                  <Link className="button button-secondary" to="/">
                    Back to dashboard
                  </Link>
                )
              }
            />
          </Card>
        ) : (
          <div className="cards-grid">
            {data.map((p) => {
              const metrics = overview.data?.projects.find((row) => row.id === p.id)?.metrics;
              const { pct, total, done, risk } = projectStats(
                { ...p, metrics },
                overview.data?.tasks ?? [],
              );
              return (
                <Link className="card project-tile" to={`/projects/${p.id}`} key={p.id}>
                  <div className="flex items-center justify-between">
                    <ProjectIcon project={p} />
                    <Badge tone={p.archived ? 'neutral' : risk ? 'rose' : 'green'}>
                      {p.archived
                        ? 'Archived'
                        : !isMock && metrics?.risk === undefined
                          ? 'Health unavailable'
                          : risk
                            ? 'At risk'
                            : 'On track'}
                    </Badge>
                  </div>
                  <h2>{p.name}</h2>
                  <p>{p.description}</p>
                  <div className="project-progress">
                    <div className="progress-track">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <span>{isMock || metrics ? <>{pct}%</> : '\u2014'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted">
                      {isMock || metrics ? (
                        <>
                          {done} / {total} tasks
                        </>
                      ) : (
                        'Task totals unavailable'
                      )}
                    </span>
                    <AvatarStack
                      members={members.data?.items.filter((m) => p.memberIds.includes(m.id)) ?? []}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
        <More query={rows} />
      </Guard>
      {params.get('create') && has(isMock ? 'project.write' : 'project.create') && (
        <ProjectForm onClose={() => setParams({})} />
      )}
    </>
  );
}
function ProjectForm({ project, onClose }: { project?: Project; onClose: () => void }) {
  const navigate = useNavigate(),
    refresh = useRefresh(),
    { toast, has } = useWorkspace(),
    members = useRead('members-all', (s) => api.members({ limit: 50 }, s));
  const mutation = useMutation({
    mutationFn: api.saveProject,
    onSuccess: async (p) => {
      await refresh();
      toast(project ? 'Project updated' : 'Project created');
      onClose();
      if (!project) void navigate(`/projects/${p.id}`);
    },
  });
  const form = (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        mutation.mutate({
          id: project?.id,
          version: project?.version,
          status:
            isMock || !project || project.archived
              ? undefined
              : (formText(f, 'project-status') as Project['status']),
          name: formText(f, 'name'),
          description: formText(f, 'description'),
          dueAt: f.get('dueAt')
            ? new Date(`${formText(f, 'dueAt')}T12:00`).toISOString()
            : undefined,
          ...(project
            ? {
                memberIds: f
                  .getAll('member')
                  .filter((value): value is string => typeof value === 'string'),
              }
            : {}),
        });
      }}
    >
      <Field name="name" label="Project name" error={mutation.error}>
        <input
          id="name"
          name="name"
          defaultValue={project?.name}
          placeholder="e.g. Spring launch"
          required
        />
      </Field>
      <Field name="description" label="Description">
        <textarea
          name="description"
          id="description"
          rows={3}
          defaultValue={project?.description}
        />
      </Field>
      {!isMock && project && !project.archived && (
        <Field name="project-status" label="Status">
          <select id="project-status" name="project-status" defaultValue={project.status}>
            {['PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED'].map((value) => (
              <option key={value} value={value}>
                {human(value)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {isMock && (
        <Field name="dueAt" label="Target date">
          <input type="date" id="dueAt" name="dueAt" defaultValue={project?.dueAt.slice(0, 10)} />
        </Field>
      )}
      {project && !isMock && !project.archived && <ProjectMembers projectId={project.id} />}
      {project && isMock && (
        <Guard query={members}>
          <fieldset className="form-stack">
            <legend>Project members</legend>
            {members.data?.items.map((m) => (
              <label className="checkbox-row" key={m.id}>
                <input
                  type="checkbox"
                  name="member"
                  value={m.id}
                  defaultChecked={project.memberIds.includes(m.id)}
                />
                {m.name} <Badge>{m.role}</Badge>
              </label>
            ))}
          </fieldset>
        </Guard>
      )}
      {mutation.isError && (
        <ErrorState
          error={mutation.error}
          retry={() => {
            mutation.reset();
            void refresh();
          }}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={mutation.isPending || (!isMock && project?.archived)}>
          {mutation.isPending ? 'Saving…' : project ? 'Save changes' : 'Create project'}
        </Button>
        {project && (isMock || has(project.archived ? 'project.update' : 'project.delete')) && (
          <Button
            variant="secondary"
            onClick={() =>
              mutation.mutate({
                id: project.id,
                version: project.version,
                archived: !project.archived,
              })
            }
          >
            {project.archived ? 'Restore project' : 'Archive project'}
          </Button>
        )}
      </div>
    </form>
  );
  return project ? (
    <Drawer title="Settings & members" onClose={onClose}>
      {form}
    </Drawer>
  ) : (
    <Modal
      title="Create project"
      description="Give your team a shared place to track this work."
      onClose={onClose}
    >
      {form}
    </Modal>
  );
}
const tabs = [
  ['board', 'Board'],
  ['dependencies', 'Dependencies'],
  ['documents', 'Documents'],
  ['risks', 'Risks'],
  ['activity', 'Activity'],
];
export function ProjectDetail() {
  const { id = '', tab = 'board' } = useParams(),
    [params, setParams] = useSearchParams(),
    { has, setCopilot, subscribe } = useWorkspace();
  const query = useRead('project', (s) => api.project(id, s), id, true, isMock ? undefined : 15000);
  const projectMembers = useRead(
    'project-members',
    (signal) => projectApi.members(id, signal),
    id,
    !isMock && !!query.data && !query.data.archived,
    15000,
  );
  const members = useRead('members-all', (s) => api.members({ limit: 50 }, s)),
    [settings, setSettings] = useState(false),
    [create, setCreate] = useState<'task' | 'milestone' | null>(null);
  const open = (task: string) => setParams({ task }),
    close = () => setParams({});
  useEffect(() => subscribe('subscribe:project', id), [id, subscribe]);
  if (!has('project.read') || !has('task.read')) return <NoAccess />;
  return (
    <Guard query={query}>
      {query.data && (
        <>
          <Link className="text-link back-link" to="/projects">
            <ArrowLeft size={17} /> Projects
          </Link>
          <PageTitle
            title={query.data.name}
            description={query.data.description}
            action={
              <>
                <AvatarStack
                  members={
                    isMock
                      ? (members.data?.items.filter((m) => query.data?.memberIds.includes(m.id)) ??
                        [])
                      : (projectMembers.data?.map((row) =>
                          member(row.userId, row.user.name, 'MEMBER'),
                        ) ?? [])
                  }
                />
                {has('ai.query') && (
                  <Button
                    variant="secondary"
                    onClick={() => setCopilot({ id, name: query.data.name })}
                  >
                    <Sparkles size={17} /> Copilot
                  </Button>
                )}
                {has(isMock ? 'project.write' : 'project.update') && (
                  <Button variant="secondary" onClick={() => setSettings(true)}>
                    <Settings2 size={17} /> Settings & members
                  </Button>
                )}
              </>
            }
          />
          <nav className="tabs" aria-label="Project views">
            {tabs
              .filter(([slug]) => slug !== 'risks' || has(isMock ? 'ai.query' : 'ai.risk_analysis'))
              .map(([slug, label]) => (
                <NavLink
                  key={slug}
                  end
                  to={`/projects/${id}/${slug}`}
                  className={({ isActive }) =>
                    isActive ||
                    (!location.pathname.endsWith(`/projects/${id}/${tab}`) && tab === slug)
                      ? 'active'
                      : ''
                  }
                >
                  {label}
                </NavLink>
              ))}
          </nav>
          {!isMock && query.data.archived ? (
            <Card>
              <EmptyState
                title="Project archived"
                description="Restore the project from Settings & members to resume work."
              />
            </Card>
          ) : tab === 'board' ? (
            <>
              {!isMock && (
                <ProjectOverview projectId={id} open={open} create={() => setCreate('milestone')} />
              )}
              <Board projectId={id} open={open} create={() => setCreate('task')} />
            </>
          ) : tab === 'dependencies' ? (
            <Dependencies projectId={id} open={open} />
          ) : tab === 'documents' ? (
            <DocumentLibrary projectId={id} />
          ) : tab === 'risks' ? (
            <Risks projectId={id} open={open} />
          ) : tab === 'activity' ? (
            <>
              <Timeline projectId={id} />
              {!isMock && <Comments key={id} entityType="PROJECT" entityId={id} />}
            </>
          ) : (
            <NoAccess />
          )}
          {settings && <ProjectForm project={query.data} onClose={() => setSettings(false)} />}
          {create && (
            <NewTask
              projectId={id}
              milestone={create === 'milestone'}
              onClose={() => setCreate(null)}
            />
          )}
          {params.get('task') && <TaskDrawer taskId={params.get('task') ?? ''} onClose={close} />}
        </>
      )}
    </Guard>
  );
}
function TaskTable({
  rows,
  open,
  projects = [],
}: {
  rows: Task[];
  open: (id: string) => void;
  projects?: Project[];
}) {
  return (
    <Card>
      <DataTable
        headers={['Task', 'Status', 'Priority', 'Due date']}
        rows={rows.map((t) => [
          <button className="table-task" onClick={() => open(t.id)}>
            <strong>{t.title}</strong>
            <span>
              {t.id}
              {projects.length
                ? ` · ${projects.find((p) => p.id === t.projectId)?.name ?? 'Project'}`
                : ''}
            </span>
          </button>,
          <Badge
            tone={
              t.status === 'DONE'
                ? 'green'
                : t.status === 'BLOCKED'
                  ? 'rose'
                  : t.status === 'IN_PROGRESS'
                    ? 'violet'
                    : 'neutral'
            }
          >
            {human(t.status)}
          </Badge>,
          <SeverityPill severity={t.severity} />,
          <span className={overdue(t) ? 'negative' : ''}>{dateLabel(t.dueAt)}</span>,
        ])}
      />
    </Card>
  );
}
function Board({
  projectId,
  open,
  create,
}: {
  projectId: string;
  open: (id: string) => void;
  create: () => void;
}) {
  const [filters, setFilters] = useState<{
    q?: string;
    status?: string;
    priority?: string;
    sort?: 'oldest' | 'newest';
  }>({});
  const { has, toast } = useWorkspace(),
    rows = usePage(
      'project-tasks',
      api.tasks,
      { projectId, ...filters },
      true,
      isMock ? undefined : 15000,
    ),
    refresh = useRefresh(),
    client = useQueryClient(),
    scope = useScope();
  const [list, setList] = useState(false),
    [optimistic, setOpt] = useState<Record<string, Status>>({});
  const change = useMutation({
    mutationFn: async ({ task, status }: { task: Task; status: Status }) => {
      if (isMock) await api.saveTask({ id: task.id, status, version: task.version });
      else await projectApi.move(task.id, task.version, status);
    },
    onMutate: ({ task, status }) => setOpt((o) => ({ ...o, [task.id]: status })),
    onSettled: async (_, error, { task }) => {
      const reset = () =>
        setOpt((prior) => {
          const next = { ...prior };
          delete next[task.id];
          return next;
        });
      if (error) reset();
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        await client.invalidateQueries({ queryKey: [...scope, 'task', task.id] });
        toast('Updated by someone else');
      }
      await refresh();
      if (!error) reset();
    },
  });
  const tasks = rows.items.map((t) => ({ ...t, status: optimistic[t.id] ?? t.status }));
  const columns = isMock
    ? [...new Set([...statuses, ...tasks.map((t) => t.status)])]
    : liveStatuses;
  return (
    <>
      {!isMock && (
        <div className="toolbar">
          <input
            aria-label="Search project tasks"
            placeholder="Search tasks"
            value={filters.q ?? ''}
            onChange={(event) => setFilters({ ...filters, q: event.target.value })}
          />
          <select
            aria-label="Project task status"
            value={filters.status ?? ''}
            onChange={(event) => setFilters({ ...filters, status: event.target.value })}
          >
            <option value="">All statuses</option>
            {liveStatuses.map((value) => (
              <option key={value} value={value}>
                {human(value)}
              </option>
            ))}
          </select>
          <select
            aria-label="Task priority"
            value={filters.priority ?? ''}
            onChange={(event) => setFilters({ ...filters, priority: event.target.value })}
          >
            <option value="">All priorities</option>
            {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((value) => (
              <option key={value} value={value}>
                {human(value)}
              </option>
            ))}
          </select>
          <select
            aria-label="Task order"
            value={filters.sort ?? 'newest'}
            onChange={(event) =>
              setFilters({
                ...filters,
                sort: event.target.value === 'oldest' ? 'oldest' : 'newest',
              })
            }
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
          </select>
        </div>
      )}
      <div className="toolbar justify-between">
        <div className="segmented" aria-label="Task layout">
          <button aria-pressed={!list} onClick={() => setList(false)}>
            <Columns3 size={16} /> Board
          </button>
          <button aria-pressed={list} onClick={() => setList(true)}>
            <List size={17} /> List
          </button>
        </div>
        {has(isMock ? 'task.write' : 'task.create') && (
          <Button onClick={create}>
            <Plus size={17} /> Add task
          </Button>
        )}
      </div>
      {change.isError &&
        !(change.error instanceof ApiError && change.error.code === 'VERSION_CONFLICT') && (
          <ErrorState
            error={change.error}
            retry={() => change.variables && change.mutate(change.variables)}
          />
        )}
      <Guard query={rows}>
        {list ? (
          tasks.length ? (
            <TaskTable rows={tasks} open={open} />
          ) : (
            <Card>
              <EmptyState
                title="No tasks yet"
                action={
                  has(isMock ? 'task.write' : 'task.create') ? (
                    <Button onClick={create}>Add task</Button>
                  ) : (
                    <Link className="text-link" to="/projects">
                      Browse projects
                    </Link>
                  )
                }
              />
            </Card>
          )
        ) : (
          <div className="board-grid">
            {columns.map((status) => (
              <section
                className="board-column"
                key={status}
                onDragOver={(e) => {
                  if (has(isMock ? 'task.write' : 'task.update')) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const task = rows.items.find(
                    (t) => t.id === e.dataTransfer.getData('text/plain'),
                  );
                  if (
                    has(isMock ? 'task.write' : 'task.update') &&
                    task &&
                    task.status !== status &&
                    !optimistic[task.id]
                  )
                    change.mutate({ task, status });
                }}
              >
                <h2>
                  <span className={`status-dot board-dot-${status}`} />
                  {human(status)} <Badge>{tasks.filter((t) => t.status === status).length}</Badge>
                </h2>
                {tasks
                  .filter((t) => t.status === status)
                  .map((t) => (
                    <button
                      draggable={has(isMock ? 'task.write' : 'task.update')}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
                      className="card task-card"
                      key={t.id}
                      onClick={() => open(t.id)}
                    >
                      <span className="mono text-muted">{t.id}</span>
                      <strong>{t.title}</strong>
                      <span className="flex flex-wrap justify-between items-center gap-2">
                        <SeverityPill severity={t.severity} />
                        <span className="text-muted">{dateLabel(t.dueAt)}</span>
                      </span>
                    </button>
                  ))}
                {!tasks.some((t) => t.status === status) && (
                  <div className="column-empty">No tasks</div>
                )}
              </section>
            ))}
          </div>
        )}
        <More query={rows} />
      </Guard>
    </>
  );
}
function NewTask({
  projectId,
  parentTaskId,
  milestone,
  onClose,
}: {
  projectId: string;
  parentTaskId?: string;
  milestone?: boolean;
  onClose: () => void;
}) {
  const refresh = useRefresh(),
    { toast } = useWorkspace();
  const m = useMutation({
    mutationFn: api.saveTask,
    onSuccess: async () => {
      await refresh();
      toast('Task created');
      onClose();
    },
  });
  return (
    <Modal
      title={milestone ? 'Add milestone' : parentTaskId ? 'Add subtask' : 'Add task'}
      onClose={onClose}
    >
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          m.mutate({
            projectId,
            parentTaskId,
            isMilestone: milestone,
            dueAt: formText(f, 'new-task-due')
              ? new Date(formText(f, 'new-task-due') + 'T12:00').toISOString()
              : undefined,
            title: formText(f, 'title').trim(),
            status: f.get('status') as Status,
          });
        }}
      >
        <Field label="Task title" name="title">
          <input id="title" name="title" required />
        </Field>
        <Field label="Status" name="status">
          <select id="status" name="status">
            {(isMock ? statuses : liveStatuses).map((s) => (
              <option key={s} value={s}>
                {human(s)}
              </option>
            ))}
          </select>
        </Field>
        {!isMock && (
          <Field name="new-task-due" label="Due date">
            <input id="new-task-due" name="new-task-due" type="date" />
          </Field>
        )}
        {m.isError && (
          <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
        )}
        <Button type="submit" disabled={m.isPending}>
          {m.isPending ? 'Saving…' : 'Add task'}
        </Button>
      </form>
    </Modal>
  );
}
export function TaskDrawer({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const { has, subscribe, toast } = useWorkspace(),
    refresh = useRefresh(),
    q = useRead('task', (s) => api.task(taskId, s), taskId, true, isMock ? undefined : 15000),
    members = useRead('members-all', (s) => api.members({ limit: 50 }, s)),
    comments = usePage('comments', api.comments, { taskId }, isMock),
    [message, setMessage] = useState(''),
    [mentions, setMentions] = useState<string[]>([]);
  const m = useMutation({
    mutationFn: api.saveTask,
    onSuccess: async () => {
      await refresh();
      toast('Task updated');
    },
    onError: async (e) => {
      if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
        await q.refetch();
        toast('Updated by someone else');
      }
    },
  });
  const comment = useMutation({
    mutationFn: api.comment,
    onSuccess: async () => {
      setMessage('');
      setMentions([]);
      await refresh();
      toast('Comment posted');
    },
  });
  useEffect(() => subscribe('subscribe:task', taskId), [taskId, subscribe]);
  const task = q.data;
  const [addingChild, setAddingChild] = useState(false);
  const activity = usePage(
    'task-activity',
    api.activity,
    { taskId },
    !isMock && has('activity.read'),
  );
  const archive = useMutation({
    mutationFn: ({ id, version }: Task) => projectApi.archiveTask(id, version),
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: () => {
      void q.refetch();
    },
  });
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!task) return;
    const f = new FormData(e.currentTarget);
    m.mutate({
      id: task.id,
      version: task.version,
      title: formText(f, 'title'),
      description: formText(f, 'description'),
      status: f.get('status') as Status,
      severity: f.get('severity') as Severity,
      assigneeId: formText(f, 'assigneeId'),
      dueAt: f.get('due')
        ? new Date(`${formText(f, 'due')}T12:00`).toISOString()
        : isMock
          ? task.dueAt
          : '',
    });
  }
  return (
    <Drawer
      title={q.isError ? 'Task' : (task?.title ?? 'Task details')}
      description={q.isError ? undefined : task?.id}
      onClose={onClose}
    >
      <Guard query={q}>
        {task && (
          <>
            <div className="mb-4 flex items-center justify-between">
              <Badge tone="violet">{human(task.status)}</Badge>
              <AvatarStack
                members={members.data?.items.filter((m) => m.id === task.assigneeId) ?? []}
              />
            </div>
            {!isMock && (
              <div className="form-stack">
                {has('task.delete') && (
                  <Button
                    variant="danger"
                    disabled={archive.isPending}
                    onClick={() => {
                      if (window.confirm('Archive this task?')) archive.mutate(task);
                    }}
                  >
                    Archive task
                  </Button>
                )}
                {archive.isError && (
                  <ErrorState error={archive.error} retry={() => void q.refetch()} />
                )}
                <SectionTitle
                  title="Subtasks"
                  action={
                    has('task.create') && (
                      <Button variant="secondary" onClick={() => setAddingChild(true)}>
                        Add subtask
                      </Button>
                    )
                  }
                />
                {task.subtasks?.map((child) => (
                  <Link key={child.id} className="text-link" to={'/tasks?task=' + child.id}>
                    {child.title}
                  </Link>
                ))}
                {addingChild && (
                  <NewTask
                    projectId={task.projectId}
                    parentTaskId={task.id}
                    onClose={() => setAddingChild(false)}
                  />
                )}
                {has('activity.read') && (
                  <Guard query={activity}>
                    <SectionTitle title="Task activity" />
                    {activity.items.map((item) => (
                      <p key={item.id}>
                        {item.title} · {stamp(item.createdAt)}
                      </p>
                    ))}
                    <More query={activity} />
                  </Guard>
                )}
              </div>
            )}
            <form className="form-stack" onSubmit={save} key={task.version}>
              <fieldset
                className="form-stack"
                disabled={!has(isMock ? 'task.write' : 'task.update')}
              >
                <Field name="title" label="Title" error={m.error}>
                  <input id="title" name="title" defaultValue={task.title} required />
                </Field>
                <Field name="description" label="Description">
                  <textarea
                    id="description"
                    name="description"
                    rows={3}
                    defaultValue={task.description}
                  />
                </Field>
                <div className="form-cols">
                  <Field name="status" label="Status">
                    <select id="status" name="status" defaultValue={task.status}>
                      {(isMock ? statuses : liveStatuses).map((s) => (
                        <option key={s} value={s}>
                          {human(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field name="severity" label="Priority">
                    <select id="severity" name="severity" defaultValue={task.severity}>
                      {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => (
                        <option key={s} value={s}>
                          {human(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div className="form-cols">
                  <Field name="assigneeId" label="Assignee">
                    <select id="assigneeId" name="assigneeId" defaultValue={task.assigneeId}>
                      {!isMock && <option value="">Unassigned</option>}
                      {members.data?.items.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      )) ?? <option value={task.assigneeId}>{task.assigneeId}</option>}
                    </select>
                  </Field>
                  <Field name="due" label="Due date">
                    <input id="due" name="due" type="date" defaultValue={task.dueAt.slice(0, 10)} />
                  </Field>
                </div>
                {has(isMock ? 'task.write' : 'task.update') && (
                  <Button type="submit" disabled={m.isPending}>
                    {m.isPending ? 'Saving…' : 'Save task'}
                  </Button>
                )}
              </fieldset>
              {m.isError &&
                !(m.error instanceof ApiError && m.error.code === 'VERSION_CONFLICT') && (
                  <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
                )}
            </form>
            {isMock ? (
              <div className="mt-6">
                <SectionTitle title="Comments" />
                <Guard query={comments}>
                  {comments.items.length ? (
                    comments.items.map((c) => (
                      <div key={c.id} className="comment">
                        <strong>{c.author}</strong>
                        <span className="text-muted">{stamp(c.createdAt)}</span>
                        <p>{c.text}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-muted">No comments yet.</p>
                  )}
                  <More query={comments} />
                </Guard>
                {has(isMock ? 'task.write' : 'comment.create') && (
                  <form
                    className="form-stack mt-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (message.trim())
                        comment.mutate({
                          taskId,
                          text: message.trim(),
                          mentionedUserIds: mentions,
                        });
                    }}
                  >
                    <Field name="message" label="Write a comment">
                      <textarea
                        id="message"
                        rows={2}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                      />
                    </Field>
                    <Field name="mentions" label="Mention members">
                      <select
                        id="mentions"
                        multiple
                        value={mentions}
                        onChange={(e) =>
                          setMentions(Array.from(e.target.selectedOptions, (x) => x.value))
                        }
                      >
                        {members.data?.items.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {comment.isError && (
                      <ErrorState
                        error={comment.error}
                        retry={() => comment.variables && comment.mutate(comment.variables)}
                      />
                    )}
                    <Button type="submit" disabled={!message.trim() || comment.isPending}>
                      Post comment
                    </Button>
                  </form>
                )}
              </div>
            ) : (
              <Comments key={taskId} entityType="TASK" entityId={taskId} />
            )}
          </>
        )}
      </Guard>
    </Drawer>
  );
}
function Dependencies({ projectId, open }: { projectId: string; open: (id: string) => void }) {
  const nodes = usePage(
      'graph-nodes',
      (p, s) => api.graphNodes(projectId, p, s),
      { projectId },
      true,
      isMock ? undefined : 15000,
    ),
    edges = usePage(
      'graph-edges',
      (p, s) => api.graphEdges(projectId, p, s),
      { projectId },
      true,
      isMock ? undefined : 15000,
    ),
    [selected, setSelected] = useState(''),
    [adding, setAdding] = useState(false);
  const impact = useRead('impact', (s) => api.impact(selected, s), selected, isMock && !!selected),
    { has, toast } = useWorkspace(),
    refresh = useRefresh();
  const m = useMutation({
    mutationFn: ({ to, from }: { to: string; from: string }) => api.dependency(to, from),
    onSuccess: async () => {
      await refresh();
      setAdding(false);
      toast('Dependency added');
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'DEPENDENCY_CYCLE') toast(e.message);
    },
  });
  const linked = nodes.items.filter((n) =>
    edges.items.some((e) => e.from === n.id || e.to === n.id),
  );
  const graphWidth = Math.min(3, Math.max(1, linked.length)) * 220;
  const graphHeight = Math.max(185, Math.ceil(linked.length / 3) * 120 + 40);
  const coord = (id: string) => {
    const i = linked.findIndex((n) => n.id === id);
    return { x: 24 + (i % 3) * 220, y: 40 + Math.floor(i / 3) * 120 };
  };
  return (
    <>
      <div className="toolbar justify-between">
        <span className="text-muted">Trace what blocks work and what’s downstream.</span>
        {has(isMock ? 'task.write' : 'task.update') && (
          <Button onClick={() => setAdding(true)} disabled={nodes.items.length < 2}>
            <Plus size={16} /> Add dependency
          </Button>
        )}
      </div>
      <Guard query={nodes}>
        <Guard query={edges}>
          {!edges.items.length ? (
            <Card>
              <EmptyState
                icon={<GitBranch size={20} />}
                title="No dependencies yet"
                action={
                  has(isMock ? 'task.write' : 'task.update') && nodes.items.length > 1 ? (
                    <Button onClick={() => setAdding(true)}>Add dependency</Button>
                  ) : (
                    <Link className="button button-secondary" to={`/projects/${projectId}/board`}>
                      Back to board
                    </Link>
                  )
                }
              />
            </Card>
          ) : (
            <Card className="graph">
              <div
                className="graph-canvas"
                style={{ minWidth: graphWidth, minHeight: graphHeight }}
              >
                <svg aria-hidden="true" width={graphWidth} height={graphHeight}>
                  <defs>
                    <marker
                      id="arrow"
                      viewBox="0 0 8 8"
                      refX="7"
                      refY="4"
                      markerWidth="7"
                      markerHeight="7"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 0 L 8 4 L 0 8 z" fill="context-stroke" />
                    </marker>
                  </defs>
                  {edges.items
                    .filter(
                      (e) =>
                        linked.some((n) => n.id === e.from) && linked.some((n) => n.id === e.to),
                    )
                    .map((e) => {
                      const a = coord(e.from),
                        b = coord(e.to);
                      return (
                        <path
                          key={e.id}
                          d={`M${a.x + 170},${a.y + 36} C${a.x + 195},${a.y + 36} ${b.x - 25},${b.y + 36} ${b.x},${b.y + 36}`}
                          fill="none"
                          strokeWidth="2"
                          markerEnd="url(#arrow)"
                          stroke={
                            linked.find((n) => n.id === e.from)?.status === 'BLOCKED'
                              ? 'var(--critical)'
                              : 'var(--accent)'
                          }
                        />
                      );
                    })}
                </svg>
                {linked.map((n) => {
                  const p = coord(n.id);
                  return (
                    <button
                      key={n.id}
                      className="graph-node card"
                      style={{ top: p.y, left: p.x }}
                      onClick={() => setSelected(n.id)}
                    >
                      <span className="mono">{n.id}</span>
                      <strong>{n.title}</strong>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
          <More query={nodes} />
          <More query={edges} />
        </Guard>
      </Guard>
      {selected && (
        <Drawer
          title="Dependency impact"
          description={nodes.items.find((n) => n.id === selected)?.title}
          onClose={() => setSelected('')}
        >
          {!isMock && (
            <LiveImpact
              projectId={projectId}
              taskId={selected}
              nodes={nodes.items}
              open={(id) => {
                setSelected('');
                open(id);
              }}
            />
          )}
          {isMock && (
            <Guard query={impact}>
              {impact.data && (
                <div className="form-stack">
                  <Badge tone="violet">{impact.data.downstream.length} downstream tasks</Badge>
                  {(
                    [
                      ['Blocked by', impact.data.blockers],
                      ['Blocks', impact.data.blocks],
                      [
                        'Recommended execution order',
                        [
                          ...impact.data.blockers,
                          ...nodes.items.filter((n) => n.id === selected),
                          ...impact.data.downstream,
                        ],
                      ],
                    ] as const
                  ).map(([label, ts]) => (
                    <div key={label}>
                      <h3>{label}</h3>
                      {ts.length ? (
                        ts.map((t, i) => (
                          <button
                            key={`${t.id}-${i}`}
                            className="pop-row"
                            onClick={() => {
                              setSelected('');
                              open(t.id);
                            }}
                          >
                            {t.title}
                            <ArrowRight size={16} />
                          </button>
                        ))
                      ) : (
                        <p className="text-muted">None</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Guard>
          )}
        </Drawer>
      )}
      {adding && (
        <Modal title="Add dependency" onClose={() => setAdding(false)}>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              m.mutate({ from: formText(f, 'from'), to: formText(f, 'to') });
            }}
          >
            {(
              [
                ['from', 'Blocking task'],
                ['to', 'Dependent task'],
              ] as const
            ).map(([n, l]) => (
              <Field key={n} name={n} label={l}>
                <select id={n} name={n} required>
                  <option value="">Choose a task</option>
                  {nodes.items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
            {m.isError && (
              <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
            )}
            <Button type="submit" disabled={m.isPending}>
              Add dependency
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
function Risks({ projectId, open }: { projectId: string; open: (id: string) => void }) {
  const { has } = useWorkspace(),
    q = useRead(
      'risks',
      (s) => api.risk(projectId, s),
      projectId,
      has(isMock ? 'ai.query' : 'ai.risk_analysis'),
    ),
    refresh = useRefresh();
  const m = useMutation({ mutationFn: () => api.runRisk(projectId), onSuccess: refresh });
  if (!has(isMock ? 'ai.query' : 'ai.risk_analysis')) return <NoAccess />;
  const run = (
    <Button onClick={() => m.mutate()} disabled={m.isPending}>
      <Sparkles size={17} />
      {m.isPending ? 'Running analysis…' : 'Run analysis'}
    </Button>
  );
  return (
    <div className="form-stack">
      {m.isError && <ErrorState error={m.error} retry={() => m.mutate()} />}
      <Guard query={q}>
        {m.isPending ? (
          <Skeleton />
        ) : !q.data ? (
          <Card>
            <EmptyState
              title="No risk analysis yet"
              description="Analyze this project’s tasks for delivery risks."
              action={run}
            />
          </Card>
        ) : (
          <Card className="p-5">
            <SectionTitle
              title="Risk analysis"
              description={`Generated ${stamp(q.data.generatedAt)}`}
              action={run}
            />
            {q.data.risks.length ? (
              q.data.risks.map((r) => (
                <div className="approval-row" key={r.id}>
                  <div className="flex items-center gap-3">
                    <strong>{r.title}</strong>
                    <SeverityPill severity={r.severity} />
                  </div>
                  <p>{r.action}</p>
                  {!isMock && r.confidence !== undefined && (
                    <p className="text-muted">Confidence {Math.round(r.confidence * 100)}%</p>
                  )}
                  {!isMock && r.evidence?.length && (
                    <details>
                      <summary>Evidence</summary>
                      {r.evidence.map((item, index) => (
                        <p key={index}>{item}</p>
                      ))}
                    </details>
                  )}
                  {r.evidenceId && (
                    <Button variant="ghost" onClick={() => open(r.evidenceId)}>
                      View evidence <ArrowRight size={16} />
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <EmptyState title="No high-risk tasks found" action={run} />
            )}
          </Card>
        )}
      </Guard>
      {!isMock && <Intelligence key={projectId} projectId={projectId} open={open} />}
    </div>
  );
}
export function WorkspaceActivity() {
  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE / ACTIVITY"
        title="Workspace activity"
        description="Recent changes across your accessible workspace."
      />
      <Timeline />
    </>
  );
}
function Timeline({ projectId }: { projectId?: string }) {
  const { has } = useWorkspace();
  const canRead = isMock || has('activity.read');
  const q = usePage('timeline', api.activity, { projectId }, canRead, isMock ? undefined : 15000);
  if (!canRead) return <NoAccess />;
  return (
    <Guard query={q}>
      <Card className="p-5">
        {q.items.length ? (
          q.items.map((a) => (
            <div className="timeline-row" key={a.id}>
              <i className="status-dot" />
              <div>
                <strong>{a.title}</strong>
                <p>{a.description}</p>
              </div>
              <span>{stamp(a.createdAt)}</span>
            </div>
          ))
        ) : (
          <EmptyState
            title="No activity yet"
            action={
              <Link
                className="button button-secondary"
                to={projectId ? `/projects/${projectId}/board` : '/'}
              >
                {projectId ? 'Go to board' : 'Back to dashboard'}
              </Link>
            }
          />
        )}
      </Card>
      <More query={q} />
    </Guard>
  );
}
export function MyTasks() {
  const { has } = useWorkspace(),
    [params, setParams] = useSearchParams(),
    requestedFlag = params.get('flag'),
    flag = requestedFlag === 'overdue' || (isMock && requestedFlag === 'risk') ? requestedFlag : '',
    task = params.get('task'),
    [status, setStatus] = useState(''),
    [projectId, setProject] = useState('');
  const work = useRead('work', api.work),
    projects = usePage('task-projects', api.projects, { limit: 50 });
  const query = usePage(
    'work-tasks',
    flag === 'risk' || flag === 'overdue' ? api.tasks : api.workTasks,
    { status, projectId, flag },
    has('task.read'),
  );
  if (!has('task.read')) return <NoAccess />;
  const deadlines = work.data?.deadlines ?? work.data?.tasks ?? [];
  const unreadMentions =
    work.data?.mentions ??
    work.data?.activity.filter((a) => a.type === 'Mention' && a.unread) ??
    [];
  const workActivity = work.data?.activity ?? [];
  const inbox = isMock
    ? workActivity.filter((item) => item.unread)
    : [...new Map([...unreadMentions, ...workActivity].map((item) => [item.id, item])).values()];
  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE / TASKS"
        title={
          flag === 'risk'
            ? 'High-risk tasks'
            : flag === 'overdue'
              ? isMock
                ? 'Overdue tasks'
                : 'Overdue task preview'
              : 'My Tasks'
        }
        description={
          flag
            ? 'Review priority work across your workspace.'
            : 'Keep track of your assignments, meetings, and mentions.'
        }
        action={
          flag && (
            <Link className="button button-secondary" to="/tasks">
              My Tasks
            </Link>
          )
        }
      />
      {!flag && (
        <Guard query={work}>
          {!isMock && <p className="text-muted">Deadline, meeting and mention previews</p>}
          <div className="summary-grid">
            {[
              ['Overdue', deadlines.filter(overdue).length],
              ['Upcoming', deadlines.filter((t) => !overdue(t) && t.status !== 'DONE').length],
              [
                'Meetings',
                work.data?.meetings.filter((m) => Date.parse(m.date) > Date.now()).length,
              ],
              ['Unread mentions', unreadMentions.length],
            ].map(([l, v]) => (
              <Card className="summary-card" key={l}>
                <span>{l}</span>
                <strong>{v ?? 0}</strong>
              </Card>
            ))}
          </div>
        </Guard>
      )}
      <div className="toolbar">
        <select aria-label="Task status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {human(s)}
            </option>
          ))}
        </select>
        <select
          aria-label="Project filter"
          value={projectId}
          onChange={(e) => setProject(e.target.value)}
        >
          <option value="">All projects</option>
          {projects.items.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <Guard query={query}>
        {query.items.length ? (
          <TaskTable
            rows={query.items}
            projects={projects.items}
            open={(id) => setParams({ ...Object.fromEntries(params), task: id })}
          />
        ) : (
          <Card>
            <EmptyState
              title={flag || status || projectId ? 'No matching tasks' : 'Nothing assigned'}
              action={
                status || projectId ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStatus('');
                      setProject('');
                    }}
                  >
                    Reset filters
                  </Button>
                ) : (
                  <Link className="button button-secondary" to="/projects">
                    Browse projects
                  </Link>
                )
              }
            />
          </Card>
        )}
        <More query={query} />
      </Guard>
      {!flag && work.data && (
        <div className="dashboard-grid mt-5">
          <Card className="p-5">
            <SectionTitle title="Upcoming meetings" />
            {work.data.meetings
              .filter((m) => Date.parse(m.date) > Date.now())
              .map((m) => (
                <Link className="pop-row" key={m.id} to={`/meetings/${m.id}`}>
                  {m.title}
                  <span>{stamp(m.date)}</span>
                </Link>
              ))}
          </Card>
          <Card className="p-5">
            <SectionTitle title="Mentions & notifications" />
            {inbox.map((a) => (
              <Link
                className="pop-row"
                key={a.id}
                to={a.projectId ? `/projects/${a.projectId}/activity` : '/projects'}
              >
                {a.title}
                <ArrowRight size={15} />
              </Link>
            ))}
          </Card>
          {!isMock && deadlines.length > 0 && (
            <Card className="p-5">
              <SectionTitle title="Task deadlines" />
              {deadlines.map((deadline) => (
                <button
                  key={deadline.id}
                  className="pop-row"
                  onClick={() => setParams({ ...Object.fromEntries(params), task: deadline.id })}
                >
                  {deadline.title}
                  <span className={overdue(deadline) ? 'negative' : 'text-muted'}>
                    {stamp(deadline.dueAt)}
                  </span>
                </button>
              ))}
            </Card>
          )}
        </div>
      )}
      {task && <TaskDrawer taskId={task} onClose={() => setParams(flag ? { flag } : {})} />}
    </>
  );
}
