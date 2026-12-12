import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, projectApi } from '@/client/runtime';
import type { ProjectMemberRole } from '@/client/project-api';
import { useRead, useRefresh, useWorkspace } from '@/shared/state';
import { dateLabel, human, type Edge, type Task } from '@/shared/model';
import { Button, Card, ErrorState, Field, SectionTitle } from '@/shared/ui';
import { Guard } from '@/shared/query-states';

function RoleSelect({
  value,
  change,
  label,
}: {
  value: ProjectMemberRole;
  change: (role: ProjectMemberRole) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const role = event.target.value;
        if (role === 'OWNER' || role === 'EDITOR' || role === 'COMMENTER' || role === 'VIEWER')
          change(role);
      }}
    >
      {value === 'OWNER' && <option>OWNER</option>}
      <option>EDITOR</option>
      <option>COMMENTER</option>
      <option>VIEWER</option>
    </select>
  );
}

export function ProjectMembers({ projectId }: { projectId: string }) {
  const project = useRead(
    'project-members',
    (signal) => projectApi.members(projectId, signal),
    projectId,
    true,
    15000,
  );
  const directory = useRead('members-all', (signal) => api.members({ limit: 50 }, signal));
  const refresh = useRefresh();
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<ProjectMemberRole>('VIEWER');
  const update = useMutation({
    mutationFn: async ({ id, role }: { id: string; role?: ProjectMemberRole }) => {
      if (role) await projectApi.upsertMember(projectId, id, role);
      else await projectApi.removeMember(projectId, id);
    },
    onSuccess: async () => {
      setUserId('');
      await refresh();
    },
  });
  return (
    <fieldset className="form-stack" disabled={update.isPending}>
      <legend>Project members</legend>
      <Guard query={project}>
        {project.data?.map((row) => (
          <div className="pop-row" key={row.userId}>
            <strong>{row.user.name}</strong>
            {row.role === 'OWNER' ? (
              <span>Owner</span>
            ) : (
              <>
                <RoleSelect
                  label={'Role for ' + row.user.name}
                  value={row.role}
                  change={(next) => update.mutate({ id: row.userId, role: next })}
                />
                <Button variant="secondary" onClick={() => update.mutate({ id: row.userId })}>
                  Remove
                </Button>
              </>
            )}
          </div>
        ))}
        <Guard query={directory}>
          <Field name="project-member" label="Add project member">
            <select
              id="project-member"
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
            >
              <option value="">Select a workspace member</option>
              {directory.data?.items
                .filter((user) => !project.data?.some((row) => row.userId === user.id))
                .map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
            </select>
          </Field>
          <RoleSelect label="New member role" value={role} change={setRole} />
          <Button
            variant="secondary"
            disabled={!userId}
            onClick={() => update.mutate({ id: userId, role })}
          >
            Add member
          </Button>
        </Guard>
      </Guard>
      {update.isError && <ErrorState error={update.error} retry={() => void project.refetch()} />}
    </fieldset>
  );
}

export function ProjectOverview({
  projectId,
  open,
  create,
}: {
  projectId: string;
  open: (id: string) => void;
  create: () => void;
}) {
  const q = useRead(
    'project-overview-detail',
    (signal) => projectApi.overview(projectId, signal),
    projectId,
    true,
    15000,
  );
  const { has } = useWorkspace();
  return (
    <Card className="p-5 mb-5">
      <Guard query={q}>
        {q.data && (
          <>
            <SectionTitle
              title="Project progress"
              description={q.data.completion.percent + '% complete'}
            />
            <p>
              {q.data.completion.done} of {q.data.completion.total} tasks done ·{' '}
              {q.data.completion.overdue} overdue
            </p>
            {q.data.healthHistory?.[0] && (
              <p>
                Latest risk score: {q.data.healthHistory[0].score} (
                {human(q.data.healthHistory[0].severity)})
              </p>
            )}
            <SectionTitle
              title="Milestones"
              action={
                has('task.create') && (
                  <Button variant="secondary" onClick={create}>
                    Create milestone
                  </Button>
                )
              }
            />
            {q.data.milestones.items.length ? (
              q.data.milestones.items.map((row) => (
                <button type="button" key={row.id} className="pop-row" onClick={() => open(row.id)}>
                  {row.title}
                  <span>
                    {human(row.status)} · {dateLabel(row.dueAt ?? '')}
                  </span>
                </button>
              ))
            ) : (
              <p>No milestones yet.</p>
            )}
            {q.data.milestones.truncated && (
              <p className="text-muted">
                Showing the milestone preview. Use the board or task list to view additional
                milestones.
              </p>
            )}
          </>
        )}
      </Guard>
    </Card>
  );
}

export function LiveImpact({
  projectId,
  taskId,
  nodes,
  open,
}: {
  projectId: string;
  taskId: string;
  nodes: Task[];
  open: (id: string) => void;
}) {
  const q = useRead(
    'live-dependency-impact',
    (signal) => projectApi.impact(projectId, taskId, signal),
    { projectId, taskId },
    true,
    15000,
  );
  const { has } = useWorkspace();
  const refresh = useRefresh();
  const remove = useMutation({
    mutationFn: ({ id, sourceTaskId }: Edge) => projectApi.removeDependency(sourceTaskId ?? '', id),
    onSuccess: refresh,
  });
  const label = (id: string) => nodes.find((node) => node.id === id)?.title ?? id;
  const data = q.data;
  const schedule = data?.schedule?.stale ? null : data?.schedule?.impact;
  const direct =
    data?.direct.flatMap((edge): Edge[] => {
      if (edge.dependencyType !== 'BLOCKS' && edge.dependencyType !== 'BLOCKED_BY') return [];
      return [
        {
          id: edge.id,
          sourceTaskId: edge.sourceTaskId,
          from: edge.dependencyType === 'BLOCKS' ? edge.sourceTaskId : edge.targetTaskId,
          to: edge.dependencyType === 'BLOCKS' ? edge.targetTaskId : edge.sourceTaskId,
        },
      ];
    }) ?? [];
  return (
    <Guard query={q}>
      {data && (
        <div className="form-stack">
          <p>
            {data.impact.totalImpactedCount} downstream tasks · {data.impact.maxDepth} levels
          </p>
          <SectionTitle title="Recommended execution order" />
          {data.impact.topologicalOrder.map((id) => (
            <Button key={id} variant="secondary" onClick={() => open(id)}>
              {label(id)}
            </Button>
          ))}
          <SectionTitle title="Critical path" />
          {schedule?.criticalPath.length ? (
            <>
              <p>
                {schedule.criticalHours === null
                  ? 'Duration unavailable'
                  : schedule.criticalHours + ' hours'}{' '}
                · {human(schedule.confidence)} confidence
              </p>
              {schedule.criticalPath.map((id) => (
                <button key={id} className="pop-row" onClick={() => open(id)}>
                  {label(id)}
                </button>
              ))}
              {schedule.assumptions.map((assumption) => (
                <p className="text-muted" key={assumption}>
                  {assumption}
                </p>
              ))}
            </>
          ) : (
            <p className="text-muted">
              {data.schedule?.stale
                ? 'Schedule impact is being recalculated.'
                : 'Schedule estimates are unavailable for this task.'}
            </p>
          )}
          <SectionTitle title="Direct dependencies" />
          {direct
            .filter((edge) => edge.from === taskId || edge.to === taskId)
            .map((edge) => (
              <div key={edge.id} className="pop-row">
                <button
                  className="text-link"
                  onClick={() => open(edge.from === taskId ? edge.to : edge.from)}
                >
                  {edge.from === taskId
                    ? 'Blocks ' + label(edge.to)
                    : 'Blocked by ' + label(edge.from)}
                </button>
                {has('task.update') && edge.sourceTaskId && (
                  <Button
                    variant="secondary"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(edge)}
                  >
                    Remove dependency
                  </Button>
                )}
              </div>
            ))}
          {remove.isError && <ErrorState error={remove.error} retry={() => void q.refetch()} />}
        </div>
      )}
    </Guard>
  );
}
