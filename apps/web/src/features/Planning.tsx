import { useMutation } from '@tanstack/react-query';
import { EditProjectPlanSchema, SubmitProductBriefSchema } from '@nexora/contracts';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useState, type FormEvent } from 'react';
import { api, isMock, projectApi } from '@/client/runtime';
import { formText } from '@/shared/forms';
import { usePage, useRead, useRefresh, useWorkspace } from '@/shared/state';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  NoAccess,
  PageTitle,
  SectionTitle,
} from '@/shared/ui';
import { Guard, More } from '@/shared/query-states';

export function ProjectPlanning() {
  const { id } = useParams();
  const [query] = useSearchParams();
  const { has } = useWorkspace();
  if (isMock || !has('project.read')) return <NoAccess />;
  const canWrite = has('project.create') && has('task.create') && has('task.update');
  if (!id && !canWrite) return <NoAccess />;
  return (
    <>
      <Link className="text-link back-link" to="/projects">
        Projects
      </Link>
      <PageTitle eyebrow="WORKSPACE / PROJECTS" title={id ? 'Project plan' : 'Plan a project'} />
      {id ? (
        <PlanReview key={id} id={id} canWrite={canWrite} />
      ) : (
        <Brief contextProjectId={query.get('project') ?? undefined} />
      )}
    </>
  );
}

function Brief({ contextProjectId }: { contextProjectId?: string }) {
  const navigate = useNavigate();
  const [validation, setValidation] = useState('');
  const documents = usePage('plan-source-documents', api.documents);
  const submit = useMutation({
    mutationFn: projectApi.submitPlan,
    onSuccess: (result) => {
      void navigate('/project-plans/' + result.id);
    },
  });
  function queue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const brief = formText(form, 'brief').trim();
    const deadline = formText(form, 'deadline');
    const result = SubmitProductBriefSchema.safeParse({
      brief: brief || undefined,
      contextProjectId,
      documentIds: form
        .getAll('document')
        .filter((value): value is string => typeof value === 'string'),
      deadline: deadline ? new Date(deadline + 'T23:59:59').toISOString() : undefined,
    });
    if (result.success) {
      setValidation('');
      submit.mutate(result.data);
    } else
      setValidation(result.error.issues[0]?.message ?? 'Enter a brief or select source documents.');
  }
  return (
    <Card className="p-5">
      <form className="form-stack" onSubmit={queue}>
        <Field name="brief" label="Product brief">
          <textarea id="brief" name="brief" maxLength={12000} rows={7} />
        </Field>
        <Field name="deadline" label="Planning deadline">
          <input id="deadline" name="deadline" type="date" />
        </Field>
        <Guard query={documents}>
          <fieldset className="form-stack">
            <legend>Source documents</legend>
            {documents.items
              .filter((row) => row.status === 'READY')
              .map((row) => (
                <label key={row.id} className="checkbox-row">
                  <input type="checkbox" name="document" value={row.id} />
                  {row.title}
                </label>
              ))}
          </fieldset>
          <More query={documents} />
        </Guard>
        {submit.isError && <ErrorState error={submit.error} retry={() => submit.reset()} />}
        {validation && (
          <p role="alert" className="negative">
            {validation}
          </p>
        )}
        <Button type="submit" disabled={submit.isPending}>
          Generate plan
        </Button>
      </form>
    </Card>
  );
}

function PlanReview({ id, canWrite }: { id: string; canWrite: boolean }) {
  const { has } = useWorkspace();
  const refresh = useRefresh();
  const query = useRead('project-plan', (signal) => projectApi.plan(id, signal), id, true, 4000);
  const action = useMutation({
    mutationFn: async ({ kind, version }: { kind: 'approve' | 'apply'; version: number }) =>
      kind === 'approve'
        ? await projectApi.approvePlan(id, version)
        : await projectApi.applyPlan(id, version),
    onSuccess: refresh,
  });
  const edit = useMutation({
    mutationFn: ({ raw, version }: { raw: string; version: number }) => {
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        throw new Error('Enter valid JSON for the plan.');
      }
      const input = EditProjectPlanSchema.safeParse({ version, content: json });
      if (!input.success)
        throw new Error(input.error.issues[0]?.message ?? 'Invalid plan content.');
      return projectApi.editPlan(id, input.data.version, input.data.content);
    },
    onSuccess: refresh,
  });
  const regenerate = useMutation({
    mutationFn: (version: number) => projectApi.regeneratePlan(id, version),
    onSuccess: refresh,
  });
  const compare = useMutation({
    mutationFn: ({ from, to }: { from: number; to: number }) =>
      projectApi.comparePlans(id, from, to),
  });
  const plan = query.data;
  if (!plan) return <Guard query={query}>{null}</Guard>;
  const preview = plan.preview;
  const projectId =
    typeof plan.result === 'object' &&
    plan.result &&
    !Array.isArray(plan.result) &&
    'projectId' in plan.result &&
    typeof plan.result.projectId === 'string'
      ? plan.result.projectId
      : null;
  const canApply =
    canWrite &&
    plan.approval &&
    !plan.approval.stale &&
    !!plan.approval.expiresAt &&
    Date.parse(plan.approval.expiresAt) > Date.now();
  return (
    <Guard query={query}>
      <div className="form-stack">
        <Card className="p-5 form-stack">
          <SectionTitle title={plan.content?.name ?? 'Plan status'} />
          <p role="status">
            Version {plan.currentVersion}: {plan.appliedVersion ? 'Applied' : plan.status}
          </p>
          {plan.failureCode && <p className="negative">{plan.failureCode}</p>}
          {plan.status === 'QUEUED' && (
            <p>Generation is in progress. This page refreshes automatically.</p>
          )}
          {projectId && (
            <Link className="text-link" to={'/projects/' + projectId}>
              Open created project
            </Link>
          )}
          {preview && (
            <>
              <SectionTitle title="Proposed changes" />
              <p>
                {preview.project.name}: {preview.milestones.length} milestones,{' '}
                {preview.tasks.length} tasks and {preview.dependencies.length} dependencies
              </p>
              {preview.milestones.map((row) => (
                <p key={row.key}>Milestone: {row.title}</p>
              ))}
              {preview.tasks.map((row) => (
                <p key={row.key}>
                  {row.title} ({row.priority}, {row.estimatedHours}h)
                </p>
              ))}
              {preview.dependencies.map((row) => (
                <p key={row.before + ':' + row.after}>
                  {row.before} before {row.after}
                </p>
              ))}
            </>
          )}
          {plan.analysis && (
            <>
              <p>
                Critical path: {plan.analysis.criticalPath.join(' / ')} (
                {plan.analysis.criticalHours}h)
              </p>
              {plan.analysis.impossibleDeadline && (
                <p className="negative">The requested deadline is infeasible.</p>
              )}
            </>
          )}
          {plan.approval && (
            <p>
              {plan.approval.stale
                ? 'Approval has expired or is stale.'
                : 'This version has an approval.'}
            </p>
          )}
          {action.isError && <ErrorState error={action.error} retry={() => void query.refetch()} />}
          {plan.status === 'READY' && preview && !plan.appliedVersion && (
            <div className="toolbar">
              {has('agent.approve') && (
                <Button
                  disabled={action.isPending || edit.isPending}
                  onClick={() => action.mutate({ kind: 'approve', version: plan.currentVersion })}
                >
                  Approve version {plan.currentVersion}
                </Button>
              )}
              {canWrite && (
                <Button
                  disabled={!canApply || action.isPending || edit.isPending}
                  onClick={() => action.mutate({ kind: 'apply', version: plan.currentVersion })}
                >
                  Apply approved plan
                </Button>
              )}
            </div>
          )}
        </Card>
        {canWrite && plan.content && !plan.appliedVersion && (
          <Card className="p-5">
            <SectionTitle
              title="Edit plan"
              description="Saving creates a new version that requires its own approval."
            />
            <form
              className="form-stack"
              key={plan.currentVersion}
              onSubmit={(event) => {
                event.preventDefault();
                edit.mutate({
                  raw: formText(new FormData(event.currentTarget), 'content'),
                  version: plan.currentVersion,
                });
              }}
            >
              <Field name="plan-content" label="Structured plan content">
                <textarea
                  id="plan-content"
                  name="content"
                  rows={14}
                  className="mono"
                  defaultValue={JSON.stringify(plan.content, null, 2)}
                  required
                />
              </Field>
              {edit.isError && <ErrorState error={edit.error} retry={() => void query.refetch()} />}
              <Button type="submit" disabled={edit.isPending || action.isPending}>
                Save new version
              </Button>
            </form>
          </Card>
        )}
        {canWrite && !plan.appliedVersion && plan.status !== 'QUEUED' && (
          <Card className="p-5 form-stack">
            <SectionTitle
              title="Regenerate draft"
              description="Generation creates a new version that needs its own approval."
            />
            <Button
              variant="secondary"
              disabled={regenerate.isPending || action.isPending || edit.isPending}
              onClick={() => regenerate.mutate(plan.currentVersion)}
            >
              Regenerate plan
            </Button>
            {regenerate.isError && (
              <ErrorState error={regenerate.error} retry={() => void query.refetch()} />
            )}
          </Card>
        )}
        {plan.currentVersion > 1 && (
          <Card className="p-5 form-stack">
            <SectionTitle title="Compare plan versions" />
            <form
              className="toolbar"
              key={plan.currentVersion}
              onSubmit={(event) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                compare.mutate({ from: Number(values.get('from')), to: Number(values.get('to')) });
              }}
            >
              <Field label="From version" name="compare-from">
                <input
                  id="compare-from"
                  name="from"
                  type="number"
                  min={1}
                  max={plan.currentVersion}
                  defaultValue={plan.currentVersion - 1}
                  required
                />
              </Field>
              <Field label="To version" name="compare-to">
                <input
                  id="compare-to"
                  name="to"
                  type="number"
                  min={1}
                  max={plan.currentVersion}
                  defaultValue={plan.currentVersion}
                  required
                />
              </Field>
              <Button variant="secondary" type="submit" disabled={compare.isPending}>
                Compare versions
              </Button>
            </form>
            {compare.isError && <ErrorState error={compare.error} retry={() => compare.reset()} />}
            {compare.data && (
              <div aria-live="polite">
                <p>
                  Version {compare.data.from} to {compare.data.to}
                </p>
                {compare.data.added.map((task) => (
                  <p key={task.id}>Added: {task.title}</p>
                ))}
                {compare.data.removed.map((task) => (
                  <p key={task.id}>Removed: {task.title}</p>
                ))}
                {compare.data.changed.map(({ before, after }) => (
                  <p key={after.id}>
                    Changed: {before.title} to {after.title}
                  </p>
                ))}
                {compare.data.sections.length ? (
                  <p>Changed sections: {compare.data.sections.join(', ')}</p>
                ) : null}
                {!compare.data.added.length &&
                  !compare.data.removed.length &&
                  !compare.data.changed.length &&
                  !compare.data.sections.length && <p>No changes</p>}
              </div>
            )}
          </Card>
        )}
        {plan.status === 'FAILED' && (
          <Card>
            <EmptyState
              title="Plan generation failed"
              action={<Link to="/project-plans">Submit another brief</Link>}
            />
          </Card>
        )}
      </div>
    </Guard>
  );
}
