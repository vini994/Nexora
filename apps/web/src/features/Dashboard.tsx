import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Globe2,
  Layers3,
  ShieldAlert,
  Smartphone,
  Sparkles,
  TriangleAlert,
  Boxes,
} from 'lucide-react';
import { Link } from 'react-router';
import { api, isMock } from '@/client/runtime';
import {
  dateLabel,
  highRisk,
  overdue,
  stamp,
  type Dashboard as DashboardData,
  type Project,
  type Task,
} from '@/shared/model';
import { usePage, useRead, useWorkspace } from '@/shared/state';
import {
  AvatarStack,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  NoAccess,
  SectionTitle,
  Skeleton,
} from '@/shared/ui';

const projectIcons = { layers: Layers3, globe: Globe2, smartphone: Smartphone, boxes: Boxes };
export function ProjectIcon({ project }: { project: Project }) {
  const Icon = projectIcons[project.icon as keyof typeof projectIcons] ?? Layers3;
  return (
    <span className={`tile tone-${project.color}`}>
      <Icon size={19} />
    </span>
  );
}
export const projectStats = (p: Project, tasks: Task[]) => {
  const rows = tasks.filter((t) => t.projectId === p.id),
    done = p.metrics?.done ?? rows.filter((t) => t.status === 'DONE').length,
    total = p.metrics?.total ?? rows.length;
  return {
    total,
    done,
    pct: total ? Math.round((100 * done) / total) : 0,
    risk: p.metrics?.risk ?? (rows.some(highRisk) && rows.some((t) => t.status === 'BLOCKED')),
  };
};
function Orbit() {
  return (
    <svg className="orbit" viewBox="0 0 465 210" fill="none" aria-hidden="true">
      <defs>
        <pattern id="orbit-grid" width="23" height="23" patternUnits="userSpaceOnUse">
          <path d="M 23 0 L 0 0 0 23" stroke="var(--art-line)" strokeWidth=".65" />
        </pattern>
        <radialGradient id="grid-fade">
          <stop stopColor="white" />
          <stop offset="1" stopColor="black" />
        </radialGradient>
        <mask id="orbit-mask">
          <rect width="465" height="210" fill="url(#grid-fade)" />
        </mask>
        <linearGradient id="core" x1="-36" y1="-43" x2="36" y2="42" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--art-core-light)" />
          <stop offset="1" stopColor="var(--art-core-dark)" />
        </linearGradient>
      </defs>
      <rect width="465" height="210" fill="url(#orbit-grid)" mask="url(#orbit-mask)" />
      <g transform="translate(302 105)" stroke="var(--art-line)">
        <ellipse rx="158" ry="54" transform="rotate(-14)" strokeDasharray="3 5" />
        <ellipse rx="133" ry="43" transform="rotate(-18)" />
        <ellipse rx="111" ry="35" transform="rotate(24)" />
        <ellipse rx="105" ry="65" transform="rotate(-37)" opacity=".68" />
        <circle r="76" opacity=".52" />
        <path d="M-172 1H153M0-97V95" strokeDasharray="2 5" opacity=".68" />
      </g>
      <g stroke="var(--art-accent)">
        <circle cx="184" cy="137" r="5" fill="var(--surface)" />
        <circle cx="421" cy="69" r="4" fill="var(--surface)" />
        <circle cx="380" cy="153" r="4" fill="var(--surface)" />
        <circle cx="246" cy="42" r="3" fill="var(--art-accent)" />
        <path d="M144 78h12m-6-6v12m257 38h10m-5-5v10M347 33h10m-5-5v10" />
      </g>
      <g transform="translate(302 105) rotate(0)">
        <path
          d="M0-43 36-22v42L0 42-36 20v-42z"
          fill="url(#core)"
          stroke="var(--art-accent)"
          strokeWidth="1.3"
        />
        <path d="M0-43 36-22 0-1l-36-21z" fill="var(--art-core-top)" />
        <path d="m0-1 36-21v42L0 42z" fill="var(--art-core-side)" />
        <path
          d="M0-43 36-22v42L0 42-36 20v-42zM-36-22 0-1l36-21M0-1v43"
          stroke="var(--art-core-line)"
          strokeWidth="1.2"
        />
        <path d="m-2-29 4 7 8 2-8 2-4 6-3-6-7-2 7-2z" fill="var(--on-accent)" />
      </g>
      <path d="M168 165h28m211-115h25" stroke="var(--art-line)" strokeDasharray="2 3" />
    </svg>
  );
}
function Metric({
  icon: Icon,
  tone,
  label,
  value,
  caption,
  href,
  positive = false,
  dot = false,
}: {
  icon: typeof Activity;
  tone: string;
  label: string;
  value: string | number;
  caption: string;
  href: string;
  positive?: boolean;
  dot?: boolean;
}) {
  return (
    <Link to={href} className="card metric">
      <div className="flex items-center justify-between">
        <span className={`tile tone-${tone}`}>
          <Icon size={17} />
        </span>
        <ArrowUpRight size={17} className="metric-arrow" />
      </div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">
        {value}
        {dot && <i className="health-dot" />}
      </div>
      <div className={`metric-caption ${positive ? 'positive' : ''}`}>
        {positive && <ArrowDownRight size={14} />} {caption}
      </div>
    </Link>
  );
}
function ProjectRows({ data }: { data: DashboardData }) {
  const people = useRead('dashboard-members', (s) => api.members({ limit: 50 }, s), null, isMock);
  return (
    <Card className="dashboard-card">
      <SectionTitle
        title="Project overview"
        description="Progress across your active projects"
        action={
          <Link className="text-link section-link" to="/projects">
            View all <ArrowRight size={15} />
          </Link>
        }
      />
      <div className="project-column-label">
        <span>Project</span>
        <span>Progress</span>
        <span>{isMock ? 'Team' : 'Risk score'}</span>
        <span />
      </div>
      {data.projects.slice(0, 4).map((p) => {
        const { pct, done, total } = projectStats(p, data.tasks);
        return (
          <Link className="project-row" key={p.id} to={`/projects/${p.id}`}>
            <div className="flex min-w-0 items-center gap-3">
              <ProjectIcon project={p} />
              <div className="min-w-0">
                <strong className="block truncate">{p.name}</strong>
                <span className="text-muted block truncate">{p.description}</span>
              </div>
            </div>
            <div className="project-progress">
              <div className="progress-track">
                <i style={{ width: `${pct}%` }} />
              </div>
              <span title={`${done} of ${total} tasks done`}>{pct}%</span>
            </div>
            {isMock ? (
              <AvatarStack
                members={p.memberIds
                  .map((x) => people.data?.items.find((m) => m.id === x))
                  .filter((m) => m != null)}
              />
            ) : (
              <span>{p.metrics?.riskScore ?? 'Unavailable'}</span>
            )}
            <ChevronRight className="text-muted" size={16} />
          </Link>
        );
      })}
    </Card>
  );
}
function Attention({ data }: { data: DashboardData }) {
  const items = [
    ...data.tasks.filter((t) => t.severity === 'CRITICAL' && t.status !== 'DONE'),
    ...data.tasks.filter((t) => t.severity === 'HIGH' && t.status !== 'DONE'),
    ...data.tasks.filter((t) => overdue(t) && !highRisk(t)),
  ].slice(0, 3);
  return (
    <Card className="dashboard-card">
      <SectionTitle
        title="Needs attention"
        description="Priorities that could use a look"
        action={items.length > 0 ? <Badge tone="rose">{items.length}</Badge> : undefined}
      />
      {!items.length ? (
        <EmptyState
          title="All caught up"
          action={
            <Link className="text-link" to="/tasks">
              View tasks
            </Link>
          }
        />
      ) : (
        items.map((t) => {
          const blocked = t.status === 'BLOCKED';
          const Icon = blocked ? TriangleAlert : Clock3;
          return (
            <Link
              key={t.id}
              className="attention-row"
              to={`/projects/${t.projectId}/board?task=${t.id}`}
            >
              <span className={`tile ${blocked ? 'tone-rose' : 'tone-amber'}`}>
                <Icon size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <strong className="block truncate">{t.title}</strong>
                <span className="text-muted block truncate">
                  {data.projects.find((p) => p.id === t.projectId)?.name}{' '}
                  <span className="mx-1">·</span>{' '}
                  <span className={blocked ? 'negative' : 'amber-text'}>
                    {blocked ? 'Blocked' : 'Overdue'}
                  </span>
                </span>
              </div>
              <ChevronRight size={16} className="text-muted shrink-0" />
            </Link>
          );
        })
      )}
      <Link to="/tasks?flag=overdue" className="attention-foot text-link">
        Review tasks <ArrowRight size={15} />
      </Link>
    </Card>
  );
}
export function Dashboard() {
  const { user, has, setCopilot } = useWorkspace();
  const enabled = has('project.read') && has('task.read');
  const query = useRead('dashboard', api.dashboard, null, enabled);
  const meetingQuery = usePage(
    'dashboard-meetings',
    api.meetings,
    { limit: 20 },
    enabled && isMock,
  );
  const activityQuery = usePage(
    'dashboard-activity',
    api.activity,
    { limit: 3 },
    enabled && isMock,
  );
  const data = query.isError ? undefined : query.data;
  const upcoming = (isMock ? meetingQuery.items : (data?.meetings ?? []))
    .filter((m) => new Date(m.date) > new Date())
    .sort((a, b) => a.date.localeCompare(b.date));
  const activityItems = isMock ? activityQuery.items : (data?.activity ?? []);
  const today = new Date();
  const period =
    today.getHours() < 12 ? 'morning' : today.getHours() < 18 ? 'afternoon' : 'evening';
  const brief = data?.brief && Date.parse(data.brief.expiresAt) > Date.now() ? data.brief : null;
  if (!enabled) return <NoAccess />;
  return (
    <>
      <header className="dashboard-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> WORKSPACE OVERVIEW
          </div>
          <h1>
            Good {period}, {user.name.split(' ')[0]}.
          </h1>
          <p>Here’s what’s happening across your workspace today.</p>
        </div>
        <span className="date-chip">
          <CalendarDays size={17} />
          {dateLabel(today.toISOString(), { weekday: 'long', month: 'long', day: 'numeric' })}
        </span>
      </header>
      {query.isPending ? (
        <Skeleton rows={6} />
      ) : query.isError ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        data &&
        (!data.projects.length ? (
          <Card>
            <EmptyState
              title="Create your first project"
              description="Add a project to start tracking work and launch health."
              action={
                <Link
                  className="button button-primary"
                  to={
                    has(isMock ? 'project.write' : 'project.create')
                      ? '/projects?create=1'
                      : '/projects'
                  }
                >
                  {has(isMock ? 'project.write' : 'project.create')
                    ? 'Create project'
                    : 'View projects'}
                </Link>
              }
            />
          </Card>
        ) : (
          <>
            {brief && (
              <section className="ai-brief">
                <Orbit />
                <div className="brief-content">
                  <div className="brief-kicker">
                    <Sparkles size={15} /> NEXORA INTELLIGENCE <span>AI BRIEF</span>
                  </div>
                  <h2>Your workspace, at a glance.</h2>
                  <p>{brief.text}</p>
                  <Button variant="secondary" className="brief-button" onClick={() => setCopilot()}>
                    <Sparkles size={15} /> Ask Copilot <ArrowRight size={15} />
                  </Button>
                </div>
              </section>
            )}
            <div className="metric-grid">
              <Metric
                icon={Activity}
                tone="violet"
                label={isMock ? 'Launch health' : 'Tasks completed'}
                value={
                  !isMock
                    ? (data.taskCounts?.done ?? 'Unavailable')
                    : data.health === null
                      ? '—'
                      : `${data.health}%`
                }
                caption={
                  !isMock
                    ? 'Of ' + (data.taskCounts?.total ?? 0) + ' accessible tasks'
                    : data.health === null
                      ? 'No health data yet'
                      : 'Across active projects'
                }
                href="/projects"
                dot={data.health !== null}
              />
              <Metric
                icon={Clock3}
                tone="amber"
                label="Overdue tasks"
                value={data.overdueCount ?? data.tasks.filter(overdue).length}
                caption="Past their due date"
                href="/tasks?flag=overdue"
              />
              <Metric
                icon={TriangleAlert}
                tone="rose"
                label={isMock ? 'High-risk tasks' : 'High-risk projects'}
                value={
                  isMock
                    ? data.tasks.filter(highRisk).length
                    : (data.highRiskProjects?.length ?? 'Unavailable')
                }
                caption={isMock ? 'High or critical priority' : 'Latest high-risk project preview'}
                href={isMock ? '/tasks?flag=risk' : '/projects'}
              />
              <Metric
                icon={has('agent.approve') ? ShieldAlert : CalendarDays}
                tone="blue"
                label={has('agent.approve') ? 'Pending approvals' : 'Upcoming meetings'}
                value={
                  has('agent.approve') ? (data.pendingApprovals ?? 'Unavailable') : upcoming.length
                }
                caption={
                  has('agent.approve') ? 'Awaiting your review' : 'Scheduled in your workspace'
                }
                href={has('agent.approve') ? '/agents?view=approvals' : '/meetings'}
              />
            </div>
            <div className="dashboard-grid">
              <ProjectRows data={data} />
              <Attention data={data} />
            </div>
          </>
        ))
      )}
      <div className="dashboard-grid dashboard-bottom">
        <Card className="dashboard-card">
          <SectionTitle
            title="Upcoming meetings"
            description="What’s on the calendar"
            action={
              <Link to="/meetings" className="text-link section-link">
                View meetings <ArrowRight size={15} />
              </Link>
            }
          />
          {(isMock ? meetingQuery.isPending : query.isPending) ? (
            <Skeleton rows={2} />
          ) : (isMock ? meetingQuery.isError : query.isError) ? (
            <ErrorState
              error={isMock ? meetingQuery.error : query.error}
              retry={() => void (isMock ? meetingQuery.refetch() : query.refetch())}
            />
          ) : upcoming.length ? (
            upcoming.slice(0, 3).map((m) => (
              <Link to={`/meetings/${m.id}`} className="attention-row" key={m.id}>
                <span className="tile tone-blue">
                  <AudioLines size={17} />
                </span>
                <div className="flex-1">
                  <strong>{m.title}</strong>
                  <div className="text-muted">{stamp(m.date)}</div>
                </div>
                <ChevronRight size={16} />
              </Link>
            ))
          ) : (
            <EmptyState
              title="No upcoming meetings"
              action={
                <Link to="/meetings" className="text-link">
                  Meeting library
                </Link>
              }
            />
          )}
        </Card>
        <Card className="dashboard-card">
          <SectionTitle
            title="Recent activity"
            action={
              isMock ? (
                <Badge tone="green">
                  <span className="status-dot" />
                  Activity
                </Badge>
              ) : (
                has('activity.read') && (
                  <Link className="text-link" to="/activity">
                    View timeline
                  </Link>
                )
              )
            }
          />
          {(isMock ? activityQuery.isPending : query.isPending) ? (
            <Skeleton rows={2} />
          ) : (isMock ? activityQuery.isError : query.isError) ? (
            <ErrorState
              error={isMock ? activityQuery.error : query.error}
              retry={() => void (isMock ? activityQuery.refetch() : query.refetch())}
            />
          ) : activityItems.length ? (
            activityItems.map((a, i) => (
              <Link
                to={a.projectId ? `/projects/${a.projectId}/activity` : '/projects'}
                className="attention-row"
                key={a.id}
              >
                <span className="tile tone-violet">
                  {i === 0 ? <CircleCheck size={17} /> : <CircleAlert size={17} />}
                </span>
                <div>
                  <strong>{a.title}</strong>
                  <div className="text-muted">{a.description}</div>
                </div>
              </Link>
            ))
          ) : (
            <EmptyState
              title="No activity yet"
              icon={<Check size={18} />}
              action={
                <Link to="/projects" className="text-link">
                  Browse projects
                </Link>
              }
            />
          )}
        </Card>
      </div>
    </>
  );
}
