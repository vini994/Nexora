import { approvalView, runActive, type ApprovalDecision } from '@/client/ai-api';
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Bot, CalendarDays, GitBranch, Plus, ShieldCheck, Zap } from 'lucide-react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { adminApi, aiApi, api, isMock } from '@/client/runtime';
import { human, stamp, type Approval, type Role, type Run } from '@/shared/model';
import { formText } from '@/shared/forms';
import { Guard, More } from '@/shared/query-states';
import { usePage, useRead, useRefresh, useWorkspace } from '@/shared/state';
import {
  Avatar,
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

import { InviteForm } from '@/app/Identity';
import { LiveAutomations, LiveIntegrations, LivePreferences } from './Connections';
import { Billing, Governance, ProfileSettings, WorkspaceSettings } from './WorkspaceAdmin';

export function Agents() {
  const { has, toast } = useWorkspace(),
    refresh = useRefresh(),
    [params, setParams] = useSearchParams(),
    approvals = params.get('view') === 'approvals' || !has('agent.execute');
  const [prompt, setPrompt] = useState(''),
    [status, setStatus] = useState('PENDING'),
    [trace, setTrace] = useState<Run>(),
    [reason, setReason] = useState(''),
    [confirm, setConfirm] = useState<{ item: Approval; action: ApprovalDecision }>();
  const selectedId = params.get('approval') ?? '';
  const details = useRead(
    'approval-detail',
    (signal) => aiApi.approval(selectedId, signal),
    selectedId,
    !isMock && has('agent.approve') && Boolean(selectedId),
    5000,
  );
  const runs = usePage(
      'runs',
      isMock ? api.runs : aiApi.runs,
      {},
      has('agent.execute') && (isMock || !approvals),
      isMock ? undefined : 8000,
    ),
    inbox = usePage(
      'approvals',
      isMock ? api.approvals : aiApi.approvals,
      { status },
      has('agent.approve') && (isMock || approvals),
      isMock ? undefined : 8000,
    );
  const runDetail = useRead(
    'agent-run',
    (signal) => aiApi.run(trace!.id, signal),
    trace?.id,
    !isMock && Boolean(trace) && has('agent.execute'),
    (row) => (!row || runActive(row.status) ? 3000 : false),
  );
  const audit = useRead(
    'agent-audit',
    aiApi.audit,
    null,
    !isMock && Boolean(trace) && has('audit.read'),
    10000,
  );
  const cancel = useMutation({ mutationFn: aiApi.cancel, onSuccess: refresh });
  const projectId = params.get('projectId') ?? undefined;
  const run = useMutation({
    mutationFn: async (goal: string) => {
      if (isMock) await api.run(goal);
      else await aiApi.submit(goal, projectId);
    },
    onSuccess: async () => {
      setPrompt('');
      await refresh();
      toast('Agent run queued');
    },
  });
  const decision = useMutation({
    mutationFn: async ({ item, action }: { item: Approval; action: ApprovalDecision }) => {
      if (isMock) await api.decide(item.id, action);
      else await aiApi.decide(item.id, action, item.inputHash ?? '', reason);
    },
    onSuccess: async (_, v) => {
      await refresh();
      if (!isMock)
        setStatus(
          v.action === 'approve' ? 'APPROVED' : v.action === 'reject' ? 'REJECTED' : 'EXECUTED',
        );
      setConfirm(undefined);
      if (!isMock) setParams({ view: 'approvals' });
      toast(
        v.action === 'execute'
          ? 'Approved tool call executed'
          : `Tool call ${v.action === 'approve' ? 'approved' : 'rejected'}`,
      );
    },
  });
  const act = (item: Approval, action: ApprovalDecision) =>
    ['HIGH', 'CRITICAL'].includes(item.severity)
      ? setConfirm({ item, action })
      : decision.mutate({ item, action });
  if (!has('agent.execute') && !has('agent.approve')) return <NoAccess />;
  return (
    <>
      <PageTitle
        eyebrow="MANAGE / AGENTS"
        title="Agents & Approvals"
        description="Queue agent runs and review proposed actions before execution."
        action={
          !isMock &&
          has('ai.query') && (
            <Link className="button button-secondary" to="/settings/ai-budget">
              AI usage
            </Link>
          )
        }
      />
      {has('agent.execute') && (
        <Card className="p-5 mb-5">
          <SectionTitle
            title="Run agent"
            description={
              isMock
                ? 'Demo tools are simulated. No external actions are performed.'
                : 'Proposed actions can require approval before running.'
            }
          />
          <form
            className="toolbar mb-0!"
            onSubmit={(e) => {
              e.preventDefault();
              if (prompt.trim()) run.mutate(prompt.trim());
            }}
          >
            <input
              className="flex-1"
              aria-label="Agent prompt"
              value={prompt}
              maxLength={isMock ? undefined : 2000}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. Draft a release checklist for Project Atlas"
            />
            <Button type="submit" disabled={!prompt.trim() || run.isPending}>
              <Bot size={17} /> Run agent
            </Button>
          </form>
          {run.isPending && <Skeleton rows={1} />}{' '}
          {run.isError && (
            <ErrorState
              error={run.error}
              retry={() => {
                if (isMock && run.variables) run.mutate(run.variables);
                else void runs.refetch();
              }}
            />
          )}
        </Card>
      )}
      <div className="tabs" aria-label="Agent views">
        {has('agent.execute') && (
          <button
            className={!approvals ? 'active' : ''}
            aria-pressed={!approvals}
            onClick={() => setParams({})}
          >
            Run history
          </button>
        )}
        {has('agent.approve') && (
          <button
            className={approvals ? 'active' : ''}
            aria-pressed={approvals}
            onClick={() => setParams({ view: 'approvals' })}
          >
            Approval inbox
          </button>
        )}
      </div>
      {approvals ? (
        has('agent.approve') ? (
          <>
            <div className="segmented mb-4" aria-label="Approval status">
              {(isMock
                ? ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']
                : ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'EXECUTED']
              ).map((s) => (
                <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>
                  {human(s)}
                </button>
              ))}
            </div>
            <Guard query={inbox}>
              <Card className="p-5">
                {inbox.items.length ? (
                  inbox.items.map((a) => (
                    <article className="approval-row" key={a.id}>
                      <div className="flex flex-wrap items-center gap-3">
                        <strong className="mono">{a.tool}</strong>
                        <SeverityPill severity={a.severity} />
                        <Badge>{a.executed ? 'Executed' : human(a.status)}</Badge>
                      </div>
                      <pre>{JSON.stringify(a.parameters, null, 2)}</pre>
                      {!isMock && a.expiresAt && (
                        <p className="text-muted">Expires {stamp(a.expiresAt)}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {!isMock && (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              decision.reset();
                              setReason('');
                              setParams({ view: 'approvals', approval: a.id });
                            }}
                          >
                            Review request
                          </Button>
                        )}
                        {isMock && a.status === 'PENDING' && (
                          <>
                            <Button disabled={decision.isPending} onClick={() => act(a, 'approve')}>
                              Approve
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={decision.isPending}
                              onClick={() => act(a, 'reject')}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                        {isMock && a.status === 'APPROVED' && !a.executed && (
                          <Button onClick={() => act(a, 'execute')} disabled={decision.isPending}>
                            Execute
                          </Button>
                        )}
                      </div>
                    </article>
                  ))
                ) : (
                  <EmptyState
                    title={`No ${status.toLowerCase()} approvals`}
                    action={
                      <Button
                        variant="secondary"
                        onClick={() =>
                          has('agent.execute') ? setParams({}) : setStatus('PENDING')
                        }
                      >
                        {has('agent.execute') ? 'View run history' : 'Review pending'}
                      </Button>
                    }
                  />
                )}
              </Card>
              <More query={inbox} />
            </Guard>
          </>
        ) : (
          <NoAccess />
        )
      ) : (
        <Guard query={runs}>
          {runs.items.length ? (
            <Card>
              <DataTable
                headers={['Run', 'Status', 'Created', '']}
                rows={runs.items.map((r) => [
                  <div className="table-task">
                    <strong>{r.prompt}</strong>
                    <span>{r.id}</span>
                  </div>,
                  <Badge
                    tone={
                      r.status === 'COMPLETED'
                        ? 'green'
                        : r.status === 'WAITING_FOR_APPROVAL'
                          ? 'amber'
                          : 'violet'
                    }
                  >
                    {human(r.status)}
                  </Badge>,
                  stamp(r.createdAt),
                  <Button variant="ghost" onClick={() => setTrace(r)}>
                    Step trace <ArrowRight size={16} />
                  </Button>,
                ])}
              />
            </Card>
          ) : (
            <Card>
              <EmptyState
                title="No agent runs yet"
                action={
                  <Button
                    variant="secondary"
                    onClick={() => setPrompt('Draft a release checklist')}
                  >
                    Try a sample prompt
                  </Button>
                }
              />
            </Card>
          )}
          <More query={runs} />
        </Guard>
      )}
      {isMock && decision.isError && !confirm && (
        <ErrorState
          error={decision.error}
          retry={() => decision.variables && decision.mutate(decision.variables)}
        />
      )}
      {trace && (
        <Drawer
          title="Step trace"
          description={
            isMock
              ? 'Built from run status and tool-call history. Verify endpoint.'
              : 'Run status and tool execution history.'
          }
          onClose={() => setTrace(undefined)}
        >
          {isMock ? (
            <>
              {' '}
              <Badge tone="violet">
                {human(runs.items.find((r) => r.id === trace.id)?.status ?? trace.status)}
              </Badge>
              {(runs.items.find((r) => r.id === trace.id)?.steps ?? trace.steps).map((s, i) => (
                <div className="timeline-row" key={i}>
                  <i className="status-dot" />
                  <strong>{s}</strong>
                </div>
              ))}
            </>
          ) : (
            <Guard query={runDetail}>
              {runDetail.data &&
                (() => {
                  const row = runDetail.data;
                  const targets = new Set([row.id, ...(row.actions ?? []).map((item) => item.id)]);
                  const logs = audit.data ?? [];
                  return (
                    <>
                      <Badge tone="violet">{human(row.status)}</Badge>
                      <p className="text-muted">
                        Updated {stamp(row.updatedAt)} ? Step {row.currentStep} of {row.totalSteps}{' '}
                        ? {row.totalTokens.toLocaleString()} tokens
                      </p>
                      {row.error && <p role="alert">{row.error}</p>}
                      {runActive(row.status) && (
                        <Button
                          variant="secondary"
                          disabled={cancel.isPending}
                          onClick={() => cancel.mutate(row.id)}
                        >
                          Cancel run
                        </Button>
                      )}
                      {cancel.isError && (
                        <ErrorState error={cancel.error} retry={() => void runDetail.refetch()} />
                      )}
                      {row.status === 'WAITING_FOR_APPROVAL' && has('agent.approve') && (
                        <Link
                          className="text-link"
                          to="?view=approvals"
                          onClick={() => setTrace(undefined)}
                        >
                          Open approval inbox
                        </Link>
                      )}
                      {(row.actions ?? []).map((item) => (
                        <article className="approval-row" key={item.id}>
                          <div className="flex flex-wrap gap-2">
                            <strong>
                              {item.stepIndex + 1}. {item.toolName}
                            </strong>
                            <Badge>{human(item.status)}</Badge>
                            <SeverityPill severity={item.riskLevel} />
                          </div>
                          <p className="text-muted">
                            {stamp(item.updatedAt)}
                            {item.approvedAt ? ' ? Approved ' + stamp(item.approvedAt) : ''}
                          </p>
                          <details>
                            <summary>Parameters and tool result</summary>
                            <pre>{JSON.stringify(item.input, null, 2)}</pre>
                            {item.output != null && (
                              <pre>{JSON.stringify(item.output, null, 2)}</pre>
                            )}
                          </details>
                          {item.error && <p>{item.error}</p>}
                          {item.rejectionReason && <p>{item.rejectionReason}</p>}
                        </article>
                      ))}
                      {has('audit.read') && (
                        <Guard query={audit}>
                          <SectionTitle title="Recent run audit events" />
                          {logs
                            .filter(
                              (event) =>
                                event.action.startsWith('agent.') &&
                                (targets.has(event.targetId ?? '') ||
                                  (event.metadata &&
                                    typeof event.metadata === 'object' &&
                                    'agentRunId' in event.metadata &&
                                    event.metadata.agentRunId === row.id)),
                            )
                            .map((event) => (
                              <div className="timeline-row" key={event.id}>
                                <strong>{event.action}</strong>
                                <span>{stamp(event.createdAt)}</span>
                              </div>
                            ))}
                        </Guard>
                      )}
                    </>
                  );
                })()}
            </Guard>
          )}
        </Drawer>
      )}
      {!isMock && selectedId && has('agent.approve') && (
        <Modal title="Review approval" onClose={() => setParams({ view: 'approvals' })}>
          <Guard query={details}>
            {details.data &&
              (() => {
                const item = approvalView(details.data);
                const canAct = Boolean(item.expiresAt && Date.parse(item.expiresAt) > Date.now());
                const decide = (action: ApprovalDecision) => decision.mutate({ item, action });
                return (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <strong>{item.tool}</strong>
                      <SeverityPill severity={item.severity} />
                      <Badge>{human(item.status)}</Badge>
                    </div>
                    <p>
                      Run {item.runId} ? Expires {stamp(details.data.expiresAt)}
                    </p>
                    <pre>{JSON.stringify(item.parameters, null, 2)}</pre>
                    {details.data.projectId && (
                      <Link
                        className="text-link"
                        to={`/projects/${encodeURIComponent(details.data.projectId)}`}
                      >
                        Open target project
                      </Link>
                    )}
                    {details.data.rejectionReason && <p>{details.data.rejectionReason}</p>}
                    {item.status === 'PENDING' && canAct && (
                      <>
                        <Field label="Rejection reason (optional)" name="approval-reason">
                          <input
                            id="approval-reason"
                            maxLength={1000}
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                          />
                        </Field>
                        <div className="flex flex-wrap gap-2">
                          <Button disabled={decision.isPending} onClick={() => decide('approve')}>
                            Confirm approve
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={decision.isPending}
                            onClick={() => decide('reject')}
                          >
                            Confirm reject
                          </Button>
                        </div>
                      </>
                    )}
                    {item.status === 'APPROVED' &&
                      canAct &&
                      item.executionMode === 'MANUAL' &&
                      has('agent.execute') && (
                        <Button disabled={decision.isPending} onClick={() => decide('execute')}>
                          Execute approved action
                        </Button>
                      )}
                    {item.status === 'APPROVED' && item.executionMode === 'DEFERRED' && (
                      <p>Approved. Execution resumes through the agent queue.</p>
                    )}
                    {decision.isError && (
                      <ErrorState
                        error={decision.error}
                        retry={() => {
                          decision.reset();
                          void details.refetch();
                        }}
                      />
                    )}
                  </>
                );
              })()}
          </Guard>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={`Confirm ${confirm.action}`}
          description="This action is marked high or critical risk. Review the parameters before proceeding."
          onClose={() => setConfirm(undefined)}
        >
          <SeverityPill severity={confirm.item.severity} />
          <pre>{JSON.stringify(confirm.item.parameters, null, 2)}</pre>
          {decision.isError && (
            <ErrorState error={decision.error} retry={() => decision.mutate(confirm)} />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setConfirm(undefined)}>
              Cancel
            </Button>
            <Button
              variant={confirm.action === 'reject' ? 'danger' : 'primary'}
              disabled={decision.isPending}
              onClick={() => decision.mutate(confirm)}
            >
              Confirm {confirm.action}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Automations() {
  return isMock ? <DemoAutomations /> : <LiveAutomations />;
}
function DemoAutomations() {
  const { has, toast } = useWorkspace(),
    refresh = useRefresh(),
    q = usePage('automations', api.automations, {}, isMock),
    [add, setAdd] = useState(false),
    [preview, setPreview] = useState(false);
  const m = useMutation({
    mutationFn: api.saveAutomation,
    onSuccess: async () => {
      await refresh();
      setAdd(false);
      toast('Automation saved');
    },
  });
  return (
    <>
      <PageTitle
        eyebrow="MANAGE / AUTOMATIONS"
        title="Automations"
        description="Build notification rules with a trigger, condition, and action."
        action={
          <>
            <Button variant="secondary" onClick={() => setPreview(true)}>
              Digest preview
            </Button>
            {has('admin') && (
              <Button onClick={() => setAdd(true)}>
                <Plus size={17} /> New rule
              </Button>
            )}
          </>
        }
      />
      <Guard query={q}>
        {q.items.length ? (
          <Card>
            <DataTable
              headers={['When', 'If', 'Then', 'Enabled']}
              rows={q.items.map((a) => [
                a.trigger,
                `${a.field} ${a.operator.toLowerCase()} ${a.value}`,
                `Notify · ${a.channel}`,
                has('admin') ? (
                  <Button
                    variant="secondary"
                    aria-pressed={a.enabled}
                    onClick={() => m.mutate({ ...a, enabled: !a.enabled })}
                  >
                    {a.enabled ? 'Enabled' : 'Paused'}
                  </Button>
                ) : (
                  <Badge>{a.enabled ? 'Enabled' : 'Paused'}</Badge>
                ),
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon={<Zap size={20} />}
              title="No automation rules yet"
              action={
                <Button onClick={() => (has('admin') ? setAdd(true) : setPreview(true))}>
                  {has('admin') ? 'Create rule' : 'Digest preview'}
                </Button>
              }
            />
          </Card>
        )}
        <More query={q} />
      </Guard>
      {m.isError && !add && (
        <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
      )}
      {add && (
        <Modal
          title="New automation"
          description="Notification endpoint: verify before production."
          onClose={() => setAdd(false)}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              m.mutate({
                trigger: formText(f, 'trigger'),
                field: formText(f, 'field'),
                operator: formText(f, 'operator'),
                value: formText(f, 'value'),
                channel: formText(f, 'channel'),
                enabled: true,
              });
            }}
          >
            {(
              [
                ['trigger', 'When', ['Task status changes', 'Due date passes', 'Task assigned']],
                ['field', 'If field', ['Status', 'Priority', 'Project']],
                ['operator', 'Operator', ['Equals', 'Does not equal', 'Contains']],
                ['channel', 'Then notify via', ['In-app', 'Email']],
              ] as const
            ).map(([name, label, values]) => (
              <Field key={name} name={name} label={label}>
                <select name={name} id={name}>
                  {values.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
            ))}
            <Field name="value" label="Condition value">
              <input id="value" name="value" required />
            </Field>
            {m.isError && (
              <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
            )}
            <Button type="submit" disabled={m.isPending}>
              Save rule
            </Button>
          </form>
        </Modal>
      )}
      {preview && (
        <Modal
          title="Digest preview"
          description="Static sample · verify endpoint"
          onClose={() => setPreview(false)}
        >
          <Card className="p-5">
            <Badge tone="violet">Weekly digest</Badge>
            <h2 className="mt-3">Your workspace this week</h2>
            <p>Recent progress, overdue tasks, and upcoming meetings will appear here.</p>
            <div className="comment">Sample · Review the Atlas release checklist</div>
          </Card>
        </Modal>
      )}
    </>
  );
}
const settingsDetails: Record<string, [string, string]> = {
  workspace: ['Workspace', 'Manage the workspace name and identifier.'],
  profile: ['Profile', 'Manage your account information.'],
  governance: ['Data Governance', 'Manage data retention, exports and workspace deletion.'],
  billing: ['Billing', 'Review subscription plans, quotas and invoices.'],
  members: ['Members', 'Manage the people and roles in this workspace.'],
  integrations: ['Integrations', 'Connect the tools your team already uses.'],
  notifications: ['Notifications', 'Choose what Nexora sends and where you receive it.'],
  'ai-budget': [
    'AI Budget & Usage',
    'Track model usage and estimated costs for the current UTC month.',
  ],
  'audit-log': ['Audit Log', 'Review read-only workspace activity.'],
  security: ['Security', 'Review and manage your active sessions.'],
};
export function SettingsPage() {
  const { section } = useParams(),
    { has, user } = useWorkspace();
  if (!section) return <Navigate to="/settings/members" replace />;
  const details = Object.hasOwn(settingsDetails, section) ? settingsDetails[section] : undefined;
  if (
    !details ||
    (isMock && ['workspace', 'profile', 'governance', 'billing'].includes(section)) ||
    (section === 'workspace' && !has('tenant.read')) ||
    (section === 'billing' && !has('tenant.manage')) ||
    (section === 'governance' && user.role !== 'OWNER') ||
    (section === 'integrations' && !has(isMock ? 'admin' : 'integration.read')) ||
    (section === 'audit-log' && !has(isMock ? 'admin' : 'audit.read')) ||
    (section === 'ai-budget' && !has('ai.query'))
  )
    return <NoAccess />;
  const [title, description] = details;
  return (
    <>
      <PageTitle eyebrow="MANAGE / SETTINGS" title={title} description={description} />
      {section === 'workspace' ? (
        <WorkspaceSettings />
      ) : section === 'profile' ? (
        <ProfileSettings />
      ) : section === 'billing' ? (
        <Billing />
      ) : section === 'governance' ? (
        <Governance />
      ) : section === 'members' ? (
        <>
          <Members />
          {!isMock && has('membership.manage') && (
            <Card className="p-5 mt-5">
              <SectionTitle title="Invite a workspace member" />
              <InviteForm />
            </Card>
          )}
        </>
      ) : section === 'integrations' ? (
        isMock ? (
          <Integrations />
        ) : (
          <LiveIntegrations />
        )
      ) : section === 'notifications' ? (
        isMock ? (
          <Notifications />
        ) : (
          <LivePreferences />
        )
      ) : section === 'ai-budget' ? (
        <Budget />
      ) : section === 'audit-log' ? (
        isMock ? (
          <Audit />
        ) : (
          <LiveAudit />
        )
      ) : (
        <Security />
      )}
    </>
  );
}
function Members() {
  const { user, has, toast } = useWorkspace(),
    refresh = useRefresh(),
    [q, setQ] = useState(''),
    list = usePage('members', api.members, { q });
  const [removal, setRemoval] = useState<{ id: string; name: string }>();
  const remove = useMutation({
    mutationFn: adminApi.removeMember,
    onSuccess: async () => {
      setRemoval(undefined);
      await refresh();
      toast('Member removed');
    },
  });
  const change = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => api.role(id, role),
    onSuccess: async () => {
      await refresh();
      toast('Member role updated');
    },
  });
  return (
    <>
      <div className="toolbar">
        <input
          aria-label="Search members"
          placeholder="Search members…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <Guard query={list}>
        {list.items.length ? (
          <Card>
            <DataTable
              headers={isMock ? ['Member', 'Role'] : ['Member', 'Role', '']}
              rows={list.items.map((m) => [
                <div className="flex items-center gap-3">
                  <Avatar member={m} />
                  <strong>
                    {m.name}
                    {m.id === user.id ? ' (you)' : ''}
                  </strong>
                </div>,
                has(isMock ? 'admin' : 'membership.manage') &&
                m.id !== user.id &&
                m.role !== 'OWNER' &&
                (isMock || user.role === 'OWNER' || m.role !== 'ADMIN') ? (
                  <select
                    aria-label={`Role for ${m.name}`}
                    value={m.role}
                    disabled={change.isPending}
                    onChange={(e) =>
                      change.mutate({ id: m.membershipId ?? m.id, role: e.target.value as Role })
                    }
                  >
                    {(isMock || user.role === 'OWNER'
                      ? ['ADMIN', 'MANAGER', 'MEMBER', 'VIEWER']
                      : ['MANAGER', 'MEMBER', 'VIEWER']
                    ).map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                ) : (
                  <Badge tone="violet">{m.role}</Badge>
                ),
                ...(!isMock
                  ? [
                      has('membership.manage') &&
                        m.membershipId &&
                        m.id !== user.id &&
                        m.role !== 'OWNER' &&
                        (user.role === 'OWNER' || m.role !== 'ADMIN') && (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              if (m.membershipId) {
                                remove.reset();
                                setRemoval({ id: m.membershipId, name: m.name });
                              }
                            }}
                          >
                            Remove
                          </Button>
                        ),
                    ]
                  : []),
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              title="No matching members"
              action={
                <Button variant="secondary" onClick={() => setQ('')}>
                  Clear search
                </Button>
              }
            />
          </Card>
        )}
        <More query={list} />
      </Guard>
      {removal && (
        <Modal
          title="Remove workspace member?"
          onClose={() => {
            if (!remove.isPending) setRemoval(undefined);
          }}
        >
          <div className="space-y-4">
            <p>{removal.name} will lose access to the workspace.</p>
            {remove.isError && <ErrorState error={remove.error} retry={() => remove.reset()} />}
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(removal.id)}
            >
              Remove member
            </Button>
          </div>
        </Modal>
      )}
      {change.isError && (
        <ErrorState
          error={change.error}
          retry={() => change.variables && change.mutate(change.variables)}
        />
      )}
    </>
  );
}
function Integrations() {
  const query = useRead('integrations', api.integrations),
    refresh = useRefresh(),
    { toast } = useWorkspace();
  const m = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'connect' | 'sync' | 'disconnect' }) =>
      api.integration(id, action),
    onSuccess: async (x, v) => {
      if (x.authorizationUrl && v.action === 'connect') window.location.assign(x.authorizationUrl);
      else {
        await refresh();
        toast(
          v.action === 'sync'
            ? 'Sync requested'
            : `${x.name} ${x.connected ? 'connected' : 'disconnected'}`,
        );
      }
    },
  });
  return (
    <Guard query={query}>
      <div className="cards-grid">
        {query.data?.map((x) => (
          <Card className="p-5 form-stack" key={x.id}>
            <div className="flex justify-between items-center">
              <span className="tile tone-violet">
                {x.id === 'github' ? <GitBranch size={19} /> : <CalendarDays size={19} />}
              </span>
              <Badge tone={x.connected ? 'green' : 'neutral'}>
                {x.connected ? 'Connected' : 'Not connected'}
              </Badge>
            </div>
            <h2>{x.name}</h2>
            <p>
              {x.lastSync
                ? `Last sync ${stamp(x.lastSync)}`
                : isMock
                  ? 'Demo connection · no external account is linked.'
                  : 'Connect your account to start syncing.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {x.connected ? (
                <>
                  <Button
                    disabled={m.isPending}
                    onClick={() => m.mutate({ id: x.id, action: 'sync' })}
                  >
                    Sync now
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={m.isPending}
                    onClick={() => m.mutate({ id: x.id, action: 'disconnect' })}
                  >
                    Disconnect
                  </Button>
                </>
              ) : (
                <Button
                  disabled={m.isPending}
                  onClick={() => m.mutate({ id: x.id, action: 'connect' })}
                >
                  Connect
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      {!query.data?.length && (
        <Card>
          <EmptyState
            title="No integrations available"
            action={
              <Button variant="secondary" onClick={() => void query.refetch()}>
                Refresh
              </Button>
            }
          />
        </Card>
      )}
      {m.isError && (
        <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
      )}
    </Guard>
  );
}
function Notifications() {
  const q = useRead('preferences', api.preferences),
    refresh = useRefresh(),
    { toast } = useWorkspace();
  const m = useMutation({
    mutationFn: api.savePreferences,
    onSuccess: async () => {
      await refresh();
      toast('Preferences saved');
    },
  });
  return (
    <Guard query={q}>
      {q.data && (
        <Card className="p-5 max-w-2xl">
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              m.mutate({
                email: f.has('email'),
                inApp: f.has('inApp'),
                muted: f
                  .getAll('muted')
                  .filter((value): value is string => typeof value === 'string'),
                digest: formText(f, 'digest'),
              });
            }}
          >
            <SectionTitle title="Delivery preferences" />
            <label className="checkbox-row">
              <input type="checkbox" name="email" defaultChecked={q.data.email} /> Email
              notifications
            </label>
            <label className="checkbox-row">
              <input type="checkbox" name="inApp" defaultChecked={q.data.inApp} /> In-app
              notifications
            </label>
            <fieldset>
              <legend>Mute these types</legend>
              {['Task', 'Mention', 'Document'].map((t) => (
                <label className="checkbox-row" key={t}>
                  <input
                    type="checkbox"
                    name="muted"
                    value={t}
                    defaultChecked={q.data?.muted.includes(t)}
                  />{' '}
                  {t}
                </label>
              ))}
            </fieldset>
            <Field label="Digest frequency" name="digest">
              <select id="digest" name="digest" defaultValue={q.data.digest}>
                {['Off', 'Daily', 'Weekly'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            {m.isError && (
              <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
            )}
            <Button type="submit" disabled={m.isPending}>
              Save preferences
            </Button>
          </form>
        </Card>
      )}
    </Guard>
  );
}
function Budget() {
  return isMock ? <DemoBudget /> : <LiveBudget />;
}
function LiveBudget() {
  const { has, toast } = useWorkspace();
  const refresh = useRefresh();
  const usage = useRead('usage', api.usage);
  const budget = useRead('tenant-budget', aiApi.budget, null, has('ai.manage_budget'), 15000);
  const edit = useMutation({
    mutationFn: (data: FormData) => {
      const tokens = Number(formText(data, 'token-cap'));
      const cost = Number(formText(data, 'cost-cap'));
      if (!Number.isSafeInteger(tokens) || tokens < 1 || !Number.isFinite(cost) || cost < 1)
        throw new Error('Enter a positive token limit and a cost limit of at least USD 1.');
      return aiApi.saveBudget({
        monthlyTokenBudget: tokens,
        monthlyCostBudget: cost,
        hardLimitEnabled: data.has('hard-stop'),
      });
    },
    onSuccess: async () => {
      await refresh();
      toast('Budget updated');
    },
  });
  return (
    <div className="form-stack">
      <Guard query={usage}>
        {usage.data && (
          <Card className="p-5">
            <SectionTitle title={`Usage ? ${usage.data.month} UTC`} />
            {usage.data.models.length ? (
              <DataTable
                headers={['Model', 'Tokens', 'Estimated cost']}
                rows={usage.data.models.map((item) => [
                  item.id,
                  item.tokens.toLocaleString(),
                  `${item.cost.currency} ${item.cost.amount}`,
                ])}
              />
            ) : (
              <EmptyState title="No model usage yet" />
            )}
          </Card>
        )}
      </Guard>
      {has('ai.manage_budget') && (
        <Guard query={budget}>
          {budget.data && (
            <Card className="p-5 max-w-xl">
              <SectionTitle
                title="Monthly workspace budget"
                description={`Resets ${stamp(budget.data.resetAt)}`}
              />
              <p>
                {budget.data.currentMonthTokens.toLocaleString()} of{' '}
                {budget.data.monthlyTokenBudget.toLocaleString()} tokens used
              </p>
              <p>
                USD {budget.data.currentMonthCost} of USD {budget.data.monthlyCostBudget} used
              </p>
              <form
                className="form-stack"
                key={`${budget.data.monthlyTokenBudget}:${budget.data.monthlyCostBudget}:${budget.data.hardLimitEnabled}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  edit.mutate(new FormData(event.currentTarget));
                }}
              >
                <Field label="Monthly token limit" name="token-cap">
                  <input
                    id="token-cap"
                    name="token-cap"
                    type="number"
                    min="1"
                    step="1"
                    defaultValue={budget.data.monthlyTokenBudget}
                    required
                  />
                </Field>
                <Field label="Monthly cost limit (USD)" name="cost-cap">
                  <input
                    id="cost-cap"
                    name="cost-cap"
                    type="number"
                    min="1"
                    step=".01"
                    defaultValue={budget.data.monthlyCostBudget}
                    required
                  />
                </Field>
                <label>
                  <input
                    name="hard-stop"
                    type="checkbox"
                    defaultChecked={budget.data.hardLimitEnabled}
                  />{' '}
                  Enforce hard limit
                </label>
                <Button type="submit" disabled={edit.isPending}>
                  Save budget
                </Button>
                {edit.isError && (
                  <ErrorState error={edit.error} retry={() => void budget.refetch()} />
                )}
              </form>
            </Card>
          )}
        </Guard>
      )}
    </div>
  );
}
function DemoBudget() {
  const { has, toast } = useWorkspace(),
    refresh = useRefresh(),
    q = useRead('usage', api.usage);
  const budget = q.data?.budget;
  const m = useMutation({
    mutationFn: api.budget,
    onSuccess: async () => {
      await refresh();
      toast('Budget updated');
    },
  });
  return (
    <Guard query={q}>
      {q.data && (
        <div className="form-stack">
          <Card className="p-5">
            <SectionTitle title={`Usage · ${q.data.month} UTC`} />
            {q.data.models.length ? (
              <DataTable
                headers={['Model', 'Tokens', 'Estimated cost']}
                rows={q.data.models.map((x) => [
                  x.id,
                  x.tokens.toLocaleString(),
                  `${x.cost.currency} ${x.cost.amount}`,
                ])}
              />
            ) : (
              <EmptyState
                title="No model usage yet"
                action={
                  <Button variant="secondary" onClick={() => void q.refetch()}>
                    Refresh usage
                  </Button>
                }
              />
            )}
          </Card>
          {has('ai.manage_budget') && budget && (
            <Card className="p-5 max-w-xl">
              <SectionTitle title="Monthly workspace budget" />
              <form
                className="form-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  m.mutate({ amount: formText(f, 'amount'), currency: budget.currency });
                }}
              >
                <Field label={`Budget (${budget.currency})`} name="amount">
                  <input
                    id="amount"
                    name="amount"
                    type="number"
                    step=".01"
                    min="0"
                    defaultValue={budget.amount}
                    required
                  />
                </Field>
                <Button type="submit" disabled={m.isPending}>
                  Save budget
                </Button>
                {m.isError && (
                  <ErrorState error={m.error} retry={() => m.variables && m.mutate(m.variables)} />
                )}
              </form>
            </Card>
          )}
        </div>
      )}
    </Guard>
  );
}
function LiveAudit() {
  const query = useRead('admin-audit', aiApi.audit);
  const [search, setSearch] = useState('');
  const filter = search.trim().toLowerCase();
  const rows = query.data?.filter((row) =>
    [row.action, row.targetType, row.targetId, row.actorUserId].some((field) =>
      field?.toLowerCase().includes(filter),
    ),
  );
  return (
    <>
      <div className="toolbar">
        <input
          aria-label="Search audit log"
          placeholder="Search recent entries?"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <p className="mb-3">Showing up to 100 recent audit entries.</p>
      <Guard query={query}>
        <Card>
          {rows?.length ? (
            <DataTable
              headers={['Event', 'Resource', 'Actor', 'Time']}
              rows={rows.map((row) => [
                row.action,
                [row.targetType, row.targetId].filter(Boolean).join(' ? '),
                row.actorUserId ?? 'System',
                stamp(row.createdAt),
              ])}
            />
          ) : (
            <EmptyState title="No matching audit entries" />
          )}
        </Card>
      </Guard>
    </>
  );
}
function Audit() {
  const [q, setQ] = useState(''),
    [type, setType] = useState(''),
    list = usePage('audit', api.audit, { q, type });
  return (
    <>
      <div className="toolbar">
        <input
          aria-label="Search audit log"
          placeholder="Search entries…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select aria-label="Activity type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {['Task', 'Mention', 'Document'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <Guard query={list}>
        {list.items.length ? (
          <Card>
            <DataTable
              headers={['Event', 'Details', 'Type', 'Time']}
              rows={list.items.map((x) => [
                x.title,
                x.description,
                <Badge>{x.type ?? 'Workspace'}</Badge>,
                stamp(x.createdAt),
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState
              title="No matching audit entries"
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQ('');
                    setType('');
                  }}
                >
                  Reset filters
                </Button>
              }
            />
          </Card>
        )}
        <More query={list} />
      </Guard>
    </>
  );
}
function Security() {
  const q = useRead('sessions', api.sessions),
    refresh = useRefresh(),
    { toast } = useWorkspace(),
    [selected, setSelected] = useState('');
  const m = useMutation({
    mutationFn: api.revoke,
    onSuccess: async () => {
      await refresh();
      setSelected('');
      toast('Session revoked');
    },
  });
  return (
    <Guard query={q}>
      {q.data?.length ? (
        <Card>
          <DataTable
            headers={['Session', 'Last active', '']}
            rows={q.data.map((s) => [
              <span className="flex gap-2 items-center">
                <ShieldCheck size={18} />
                {s.label}
              </span>,
              stamp(s.lastActive),
              s.current ? (
                <Badge tone="green">Current session</Badge>
              ) : (
                <Button variant="secondary" onClick={() => setSelected(s.id)}>
                  Revoke
                </Button>
              ),
            ])}
          />
        </Card>
      ) : (
        <Card>
          <EmptyState
            title="No active sessions"
            action={
              <Button variant="secondary" onClick={() => void q.refetch()}>
                Refresh
              </Button>
            }
          />
        </Card>
      )}
      {selected && (
        <Modal
          title="Revoke this session?"
          description="This device will be signed out."
          onClose={() => setSelected('')}
        >
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setSelected('')}>
              Cancel
            </Button>
            <Button variant="danger" disabled={m.isPending} onClick={() => m.mutate(selected)}>
              Revoke session
            </Button>
          </div>
          {m.isError && <ErrorState error={m.error} retry={() => m.mutate(selected)} />}
        </Modal>
      )}
    </Guard>
  );
}
