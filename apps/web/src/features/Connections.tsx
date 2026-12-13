import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CalendarDays, GitBranch, Plus } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { adminApi, api, isMock } from '@/client/runtime';
import { ApiError } from '@/client/errors';
import type { Automation, Preferences, Provider } from '@/client/admin-api';
import { formText } from '@/shared/forms';
import { human, stamp } from '@/shared/model';
import { Guard, More } from '@/shared/query-states';
import { usePage, useRead, useRefresh, useWorkspace } from '@/shared/state';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  NoAccess,
  PageTitle,
  SectionTitle,
} from '@/shared/ui';

const providers = {
  GITHUB: {
    name: 'GitHub',
    icon: GitBranch,
    authorization: 'https://github.com/login/oauth/authorize',
  },
  GOOGLE_CALENDAR: {
    name: 'Google Calendar',
    icon: CalendarDays,
    authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
  },
} satisfies Record<Provider, { name: string; icon: typeof GitBranch; authorization: string }>;
const callbackPath = '/settings/integrations';
const oauthKey = 'nexora:integration-oauth';

export function LiveIntegrations() {
  const { user, has, toast } = useWorkspace();
  const manage = has('integration.manage');
  const [params, setParams] = useSearchParams();
  const refresh = useRefresh();
  const [selected, setSelected] = useState('');
  const [callbackError, setCallbackError] = useState<unknown>();
  const handled = useRef(false);
  const redirectUri = window.location.origin + callbackPath;
  const start = useMutation({
    mutationFn: async (provider: Provider) => {
      const response = await adminApi.authorize(provider, redirectUri);
      const url = new URL(response.authorizationUrl);
      if (
        url.origin + url.pathname !== providers[provider].authorization ||
        url.username ||
        url.password
      )
        throw new ApiError(
          'INVALID_AUTHORIZATION_URL',
          'The provider returned an unexpected authorization URL.',
          '',
          502,
        );
      sessionStorage.setItem(
        oauthKey,
        JSON.stringify({
          provider,
          userId: user.id,
          tenantId: user.tenantId,
          state: response.state,
        }),
      );
      window.location.assign(url.href);
    },
  });
  const finish = useMutation({
    mutationFn: ({ provider, code, state }: { provider: Provider; code: string; state: string }) =>
      adminApi.connect(provider, { code, state, redirectUri }),
    onSuccess: async () => {
      await refresh();
      toast('Integration connected');
    },
  });
  const sync = useMutation({
    mutationFn: adminApi.sync,
    onSettled: refresh,
    onSuccess: (result) =>
      toast(
        result.hasMore
          ? 'Sync page completed. More items are available.'
          : 'Sync completed · ' + result.syncedCount + ' items',
      ),
  });
  const disconnect = useMutation({
    mutationFn: adminApi.disconnect,
    onSuccess: async () => {
      setSelected('');
      await refresh();
      toast('Integration disconnected');
    },
  });
  useEffect(() => {
    if (handled.current || !['code', 'state', 'error'].some((key) => params.has(key))) return;
    handled.current = true;
    const code = params.get('code');
    const state = params.get('state');
    setParams({}, { replace: true });
    try {
      const stored = sessionStorage.getItem(oauthKey);
      sessionStorage.removeItem(oauthKey);
      const attempt = stored
        ? (JSON.parse(stored) as {
            provider?: unknown;
            userId?: unknown;
            tenantId?: unknown;
            state?: unknown;
          })
        : null;
      const provider = attempt?.provider;
      if (
        !manage ||
        !state ||
        state !== attempt?.state ||
        attempt.userId !== user.id ||
        attempt.tenantId !== user.tenantId ||
        (provider !== 'GITHUB' && provider !== 'GOOGLE_CALENDAR')
      )
        throw new Error(
          'This authorization belongs to a different session or workspace. Start a new connection.',
        );
      if (params.has('error') || !code)
        throw new Error('The provider did not authorize the connection.');
      finish.mutate({ provider, code, state });
    } catch (error) {
      setCallbackError(error);
    }
  }, [finish, manage, params, setParams, user.id, user.tenantId]);

  const returningFromProvider = ['code', 'state', 'error'].some((key) => params.has(key));
  const query = useRead(
    'connected-integrations',
    adminApi.integrations,
    null,
    has('integration.read') && !returningFromProvider && !finish.isPending,
    15000,
  );

  if (!has('integration.read')) return <NoAccess />;
  const busy = start.isPending || finish.isPending || sync.isPending || disconnect.isPending;
  return (
    <div className="space-y-4">
      {callbackError != null && (
        <ErrorState error={callbackError} retry={() => setCallbackError(undefined)} />
      )}
      {finish.isPending && <p role="status">Completing connection…</p>}
      {finish.isError && <ErrorState error={finish.error} retry={() => finish.reset()} />}
      {start.isError && <ErrorState error={start.error} retry={() => start.reset()} />}
      {sync.isError && (
        <ErrorState
          error={sync.error}
          retry={() => {
            sync.reset();
            void query.refetch();
          }}
        />
      )}
      <Guard query={query}>
        <div className="cards-grid">
          {(Object.keys(providers) as Provider[]).map((provider) => {
            const { name, icon: Icon } = providers[provider];
            const integration = query.data?.find((row) => row.provider === provider);
            const status = integration?.status ?? 'DISCONNECTED';
            const active = integration && status !== 'DISCONNECTED';
            const lastSync = integration?.metadata?.lastSyncedAt;
            return (
              <Card key={provider} className="p-5 form-stack">
                <div className="flex justify-between items-center">
                  <span className="tile tone-violet">
                    <Icon size={19} />
                  </span>
                  <Badge
                    tone={
                      status === 'CONNECTED' ? 'green' : status === 'ERROR' ? 'orange' : 'neutral'
                    }
                  >
                    {status === 'DISCONNECTED' ? 'Not connected' : human(status)}
                  </Badge>
                </div>
                <h2>{name}</h2>
                {typeof lastSync === 'string' && <p>Last successful sync · {stamp(lastSync)}</p>}
                {!active && <p>Connect your account to start syncing.</p>}
                {status === 'ERROR' && (
                  <p>Sync failed. Try syncing again or reconnect your account.</p>
                )}
                {manage && (
                  <div className="flex flex-wrap gap-2">
                    {(!active || status === 'ERROR') && (
                      <Button
                        disabled={busy}
                        aria-label={(active ? 'Reconnect ' : 'Connect ') + name}
                        onClick={() => {
                          setCallbackError(undefined);
                          finish.reset();
                          start.mutate(provider);
                        }}
                      >
                        {active ? 'Reconnect' : 'Connect'}
                      </Button>
                    )}
                    {active && (
                      <>
                        <Button
                          disabled={busy || status === 'SYNCING'}
                          onClick={() => sync.mutate(integration.id)}
                        >
                          Sync now
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy || status === 'SYNCING'}
                          onClick={() => {
                            disconnect.reset();
                            setSelected(integration.id);
                          }}
                        >
                          Disconnect
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </Guard>
      {selected && (
        <Modal
          title="Disconnect integration?"
          onClose={() => {
            if (!disconnect.isPending) setSelected('');
          }}
        >
          <div className="space-y-4">
            <p>This stops synchronization and removes the saved credentials for this workspace.</p>
            {disconnect.isError && (
              <ErrorState error={disconnect.error} retry={() => disconnect.reset()} />
            )}
            <Button
              variant="danger"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate(selected)}
            >
              Disconnect integration
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

const types: NonNullable<Preferences['mutedTypes']> = [
  'MENTION',
  'TASK_ASSIGNED',
  'TASK_OVERDUE',
  'TASK_DUE_SOON',
  'DAILY_DIGEST',
  'WEEKLY_PROJECT_HEALTH',
  'TASK_BLOCKED',
  'MEETING_ACTION_ITEM',
  'APPROVAL_REQUESTED',
  'AGENT_COMPLETED',
  'INTEGRATION_ERROR',
  'PROJECT_RISK',
  'BILLING_UPDATE',
];

export function LivePreferences() {
  const query = useRead('notification-preferences', adminApi.preferences);
  const { toast } = useWorkspace();
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: adminApi.updatePreferences,
    onSuccess: async () => {
      await refresh();
      toast('Notification preferences saved');
    },
  });
  const preferences = query.data;
  return (
    <Guard query={query}>
      {preferences && (
        <Card className="p-5 max-w-2xl">
          <form
            className="form-stack"
            key={preferences.updatedAt}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              save.mutate({
                emailEnabled: data.has('email'),
                inAppEnabled: data.has('inApp'),
                digestFrequency: formText(data, 'frequency') as Preferences['digestFrequency'],
                timeZone: formText(data, 'time-zone'),
                mutedTypes: types.filter((value) => data.has(value)),
              });
            }}
          >
            <SectionTitle title="Delivery preferences" />
            <div className="flex gap-4 flex-wrap">
              <label className="checkbox-row">
                <input type="checkbox" name="email" defaultChecked={preferences.emailEnabled} />{' '}
                Email notifications
              </label>
              <label className="checkbox-row">
                <input type="checkbox" name="inApp" defaultChecked={preferences.inAppEnabled} />{' '}
                In-app notifications
              </label>
            </div>
            <Field name="frequency" label="Digest frequency">
              <select id="frequency" name="frequency" defaultValue={preferences.digestFrequency}>
                <option value="NEVER">Never</option>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </Field>
            <Field name="time-zone" label="Time zone (IANA name)">
              <input
                id="time-zone"
                name="time-zone"
                defaultValue={preferences.timeZone}
                required
                maxLength={80}
              />
            </Field>
            <fieldset className="space-y-2">
              <legend>Muted notification types</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {types.map((value) => (
                  <label className="checkbox-row" key={value}>
                    <input
                      type="checkbox"
                      name={value}
                      defaultChecked={preferences.mutedTypes.includes(value)}
                    />{' '}
                    {human(value)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-3 items-center">
              <Button type="submit" disabled={save.isPending}>
                Save preferences
              </Button>
              <Link to="/notifications" className="text-link">
                Open notification center
              </Link>
              <Link to="/automations?preview=digest" className="text-link">
                Preview a digest
              </Link>
            </div>
            {save.isError && (
              <ErrorState
                error={save.error}
                retry={() => {
                  save.reset();
                  void query.refetch();
                }}
              />
            )}
          </form>
        </Card>
      )}
    </Guard>
  );
}

export function NotificationCenter() {
  const [unread, setUnread] = useState(false);
  const query = usePage(
    'notifications',
    api.notifications,
    { unreadOnly: unread || undefined },
    !isMock,
  );
  const count = useRead('notifications-count', adminApi.unread, null, !isMock, 15000);
  const refresh = useRefresh();
  const action = useMutation({
    mutationFn: (id?: string) => (id ? adminApi.read(id) : api.markRead()),
    onSuccess: refresh,
  });
  if (isMock) return <Navigate to="/settings/notifications" replace />;
  return (
    <>
      <PageTitle
        title="Notifications"
        description="Review your workspace notifications."
        action={
          <Link className="button button-secondary" to="/settings/notifications">
            Preferences
          </Link>
        }
      />
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label>
            <input
              type="checkbox"
              checked={unread}
              onChange={(event) => setUnread(event.target.checked)}
            />{' '}
            Unread only
          </label>
          <Guard query={count}>
            <Button
              variant="secondary"
              disabled={!count.data?.count || action.isPending}
              onClick={() => action.mutate(undefined)}
            >
              Mark all read{count.data?.count ? ' (' + count.data.count + ')' : ''}
            </Button>
          </Guard>
        </div>
        {action.isError && <ErrorState error={action.error} retry={() => action.reset()} />}
        <Guard query={query}>
          {query.items.length ? (
            query.items.map((item) => (
              <div key={item.id} className="notification-row">
                <div className="flex justify-between gap-3">
                  <strong>{item.title}</strong>
                  {item.unread && (
                    <Button
                      variant="ghost"
                      disabled={action.isPending}
                      onClick={() => action.mutate(item.id)}
                    >
                      Mark read
                    </Button>
                  )}
                </div>
                <span className="whitespace-pre-wrap">{item.description}</span>
                <span>{stamp(item.createdAt)}</span>
                {item.projectId && (
                  <Link to={'/projects/' + item.projectId + '/activity'} className="text-link">
                    Open project activity
                  </Link>
                )}
              </div>
            ))
          ) : (
            <EmptyState title="No notifications" />
          )}
          <More query={query} />
        </Guard>
      </Card>
    </>
  );
}

const triggers: Automation['trigger'][] = [
  'TASK_OVERDUE',
  'PROJECT_RISK_HIGH',
  'APPROVAL_REQUESTED',
  'TASK_BLOCKED',
  'TASK_ASSIGNED',
];
const actions: Automation['action'][] = [
  'NOTIFY_OWNER',
  'NOTIFY_MANAGER',
  'NOTIFY_APPROVER',
  'NOTIFY_ASSIGNEE',
];

function DigestPreview() {
  const { has } = useWorkspace();
  const [projectId, setProjectId] = useState('');
  const projects = usePage('digest-projects', api.projects, {}, has('project.read'));
  const daily = useRead('daily-digest', adminApi.digest);
  const weekly = useRead(
    'weekly-health-report',
    (signal) => adminApi.healthReport(projectId, signal),
    projectId,
    Boolean(projectId) && has('project.read'),
  );
  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-3">
        <SectionTitle title="Daily digest" />
        <Guard query={daily}>
          {daily.data?.hasContent ? (
            <p className="whitespace-pre-wrap">{daily.data.text}</p>
          ) : (
            <EmptyState title="Nothing to include in your daily digest" />
          )}
        </Guard>
      </Card>
      {has('project.read') && (
        <Card className="p-5 space-y-3">
          <SectionTitle title="Weekly project health report" />
          <Guard query={projects}>
            <Field name="digest-project" label="Select a project">
              <select
                id="digest-project"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">Choose a project</option>
                {projects.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <More query={projects} />
          </Guard>
          {projectId && (
            <Guard query={weekly}>
              <p className="whitespace-pre-wrap">{weekly.data?.text}</p>
            </Guard>
          )}
        </Card>
      )}
    </div>
  );
}

export function LiveAutomations() {
  const { user, toast } = useWorkspace();
  const manage = user.role === 'OWNER' || user.role === 'ADMIN';
  const refresh = useRefresh();
  const query = useRead('automation-rules', adminApi.automations);
  const [params, setParams] = useSearchParams();
  const [create, setCreate] = useState(false);
  const [selected, setSelected] = useState('');
  const [validation, setValidation] = useState('');
  const mutation = useMutation({
    mutationFn: (value: Automation | { id: string; enabled?: boolean }) => {
      if ('name' in value) return adminApi.createRule(value);
      return value.enabled === undefined
        ? adminApi.deleteRule(value.id)
        : adminApi.enableRule(value.id, value.enabled);
    },
    onSuccess: async () => {
      setCreate(false);
      setSelected('');
      await refresh();
      toast('Automation rules updated');
    },
  });
  return (
    <>
      <PageTitle
        eyebrow="MANAGE / AUTOMATIONS"
        title="Automations"
        description="Create workspace rules and preview scheduled reports."
        action={
          <>
            <Button variant="secondary" onClick={() => setParams({ preview: 'digest' })}>
              Digest preview
            </Button>
            {manage && (
              <Button
                onClick={() => {
                  mutation.reset();
                  setValidation('');
                  setCreate(true);
                }}
              >
                <Plus size={16} /> Create rule
              </Button>
            )}
          </>
        }
      />
      {mutation.isError && !create && !selected && (
        <ErrorState
          error={mutation.error}
          retry={() => {
            mutation.reset();
            void query.refetch();
          }}
        />
      )}
      <Guard query={query}>
        {query.data?.length ? (
          <Card>
            <DataTable
              headers={['When', 'If', 'Then', 'Enabled']}
              rows={query.data.map((rule) => [
                <div>
                  <strong>{human(rule.trigger)}</strong>
                  <p>{rule.name}</p>
                </div>,
                rule.conditions && Object.keys(rule.conditions).length ? (
                  <code className="whitespace-pre-wrap break-all">
                    {JSON.stringify(rule.conditions)}
                  </code>
                ) : (
                  'Any matching event'
                ),
                human(rule.action),
                manage ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={rule.enabled ? 'green' : 'neutral'}>
                      {rule.enabled ? 'Enabled' : 'Paused'}
                    </Badge>
                    <Button
                      variant="secondary"
                      disabled={mutation.isPending}
                      onClick={() => mutation.mutate({ id: rule.id, enabled: !rule.enabled })}
                    >
                      {rule.enabled ? 'Pause' : 'Enable'}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={mutation.isPending}
                      onClick={() => {
                        mutation.reset();
                        setSelected(rule.id);
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                ) : (
                  <Badge>{rule.enabled ? 'Enabled' : 'Paused'}</Badge>
                ),
              ])}
            />
          </Card>
        ) : (
          <Card>
            <EmptyState title="No automation rules" />
          </Card>
        )}
      </Guard>
      {create && (
        <Modal
          title="Create automation rule"
          onClose={() => {
            if (!mutation.isPending) setCreate(false);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const raw = formText(data, 'conditions');
              try {
                const conditions: unknown = raw ? JSON.parse(raw) : {};
                if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions))
                  throw new Error();
                setValidation('');
                mutation.mutate({
                  name: formText(data, 'rule-name'),
                  trigger: formText(data, 'trigger') as Automation['trigger'],
                  action: formText(data, 'action') as Automation['action'],
                  conditions: conditions as Automation['conditions'],
                });
              } catch {
                setValidation('Enter a JSON object with event fields and matching values.');
              }
            }}
          >
            <Field name="rule-name" label="Rule name">
              <input id="rule-name" name="rule-name" required maxLength={100} />
            </Field>
            <Field name="trigger" label="Trigger">
              <select id="trigger" name="trigger">
                {triggers.map((value) => (
                  <option key={value} value={value}>
                    {human(value)}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="action" label="Action">
              <select id="action" name="action">
                {actions.map((value) => (
                  <option key={value} value={value}>
                    {human(value)}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="conditions" label="Optional match conditions (JSON)" error={validation}>
              <textarea id="conditions" name="conditions" rows={3} maxLength={3000} />
            </Field>
            {mutation.isError && (
              <ErrorState error={mutation.error} retry={() => mutation.reset()} />
            )}
            <Button type="submit" disabled={mutation.isPending}>
              Create rule
            </Button>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal
          title="Delete automation rule?"
          onClose={() => {
            if (!mutation.isPending) setSelected('');
          }}
        >
          <div className="space-y-4">
            <p>The rule will stop matching workspace events.</p>
            {mutation.isError && (
              <ErrorState error={mutation.error} retry={() => mutation.reset()} />
            )}
            <Button
              variant="danger"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: selected })}
            >
              Delete rule
            </Button>
          </div>
        </Modal>
      )}
      {params.get('preview') === 'digest' && (
        <Modal title="Scheduled report previews" onClose={() => setParams({})}>
          <DigestPreview />
        </Modal>
      )}
    </>
  );
}
