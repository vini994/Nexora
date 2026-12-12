import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { adminApi } from '@/client/runtime';
import { ApiError } from '@/client/errors';
import type { ExportCollection } from '@/client/admin-api';
import { formText } from '@/shared/forms';
import { human, stamp } from '@/shared/model';
import { Guard } from '@/shared/query-states';
import { useRead, useRefresh, useWorkspace } from '@/shared/state';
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
  SectionTitle,
} from '@/shared/ui';

export function ProfileSettings() {
  const { reloadIdentity, toast } = useWorkspace();
  const query = useRead('account-profile', adminApi.profile);
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: adminApi.updateProfile,
    onSuccess: async () => {
      await refresh();
      await reloadIdentity();
      toast('Profile saved');
    },
  });
  return (
    <Guard query={query}>
      {query.data && (
        <Card className="p-5">
          <form
            className="space-y-4"
            key={query.data.updatedAt}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              save.mutate({
                name: formText(data, 'name'),
                avatarUrl: formText(data, 'avatar') || null,
              });
            }}
          >
            <Field label="Name" name="name">
              <input
                id="name"
                name="name"
                defaultValue={query.data.name}
                required
                maxLength={120}
              />
            </Field>
            <Field label="Avatar URL" name="avatar">
              <input
                id="avatar"
                name="avatar"
                type="url"
                defaultValue={query.data.avatarUrl ?? ''}
              />
            </Field>
            <p>
              {query.data.email} · {query.data.emailVerifiedAt ? 'Verified' : 'Unverified'}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link className="text-link" to="/verify-email">
                Email verification
              </Link>
              <Link className="text-link" to="/password-recovery">
                Reset password
              </Link>
              <Link className="text-link" to="/settings/security">
                Active sessions
              </Link>
            </div>
            <Button type="submit" disabled={save.isPending}>
              Save profile
            </Button>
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

export function WorkspaceSettings() {
  const { has, reloadIdentity, toast } = useWorkspace();
  const workspace = useRead('settings-workspace', adminApi.workspace, null, has('tenant.read'));
  const refresh = useRefresh();
  const save = useMutation({
    mutationFn: adminApi.rename,
    onSuccess: async () => {
      await refresh();
      await reloadIdentity();
      toast('Workspace updated');
    },
  });
  if (!has('tenant.read')) return <NoAccess />;
  return (
    <Guard query={workspace}>
      {workspace.data && (
        <Card className="p-5">
          <form
            className="space-y-4"
            key={workspace.data.name}
            onSubmit={(event) => {
              event.preventDefault();
              if (has('tenant.manage'))
                save.mutate(formText(new FormData(event.currentTarget), 'workspace-name'));
            }}
          >
            <Field label="Workspace name" name="workspace-name">
              <input
                id="workspace-name"
                name="workspace-name"
                defaultValue={workspace.data.name}
                required
                minLength={2}
                maxLength={120}
                readOnly={!has('tenant.manage')}
              />
            </Field>
            <p>Workspace slug · {workspace.data.slug}</p>
            {has('tenant.manage') && (
              <Button type="submit" disabled={save.isPending}>
                Save workspace
              </Button>
            )}
            {save.isError && (
              <ErrorState
                error={save.error}
                retry={() => {
                  save.reset();
                  void workspace.refetch();
                }}
              />
            )}
          </form>
        </Card>
      )}
    </Guard>
  );
}

const collections: ExportCollection[] = [
  'memberships',
  'projects',
  'tasks',
  'comments',
  'documents',
  'meetings',
];

function GovernanceControls() {
  const { endSession, toast } = useWorkspace();
  const refresh = useRefresh();
  const retention = useRead('retention', adminApi.retention);
  const workspace = useRead('settings-workspace', adminApi.workspace);
  const [collection, setCollection] = useState<ExportCollection>('projects');
  const [page, setPage] = useState<{ after?: string; number: number }>();
  const [deleting, setDeleting] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>();
  const exported = useRead(
    'governance-export',
    (signal) => adminApi.exportPage(collection, page?.after, signal),
    [collection, page],
    Boolean(page),
  );
  const save = useMutation({
    mutationFn: adminApi.updateRetention,
    onSuccess: async () => {
      await refresh();
      toast('Retention policy saved');
    },
  });
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <SectionTitle title="Deleted-document retention" />
        <Guard query={retention}>
          {retention.data && (
            <form
              className="space-y-4"
              key={String(retention.data.deletedDocumentRetentionDays)}
              onSubmit={(event) => {
                event.preventDefault();
                const value = formText(new FormData(event.currentTarget), 'retention');
                save.mutate(value ? Number(value) : null);
              }}
            >
              <Field name="retention" label="Retention days (blank disables scheduled cleanup)">
                <input
                  id="retention"
                  name="retention"
                  type="number"
                  min={7}
                  max={3650}
                  defaultValue={retention.data.deletedDocumentRetentionDays ?? ''}
                />
              </Field>
              <Button type="submit" disabled={save.isPending}>
                Save retention policy
              </Button>
              {save.isError && (
                <ErrorState
                  error={save.error}
                  retry={() => {
                    save.reset();
                    void retention.refetch();
                  }}
                />
              )}
            </form>
          )}
        </Guard>
      </Card>
      <Card className="p-5 space-y-4">
        <SectionTitle title="Workspace data export" />
        <Field label="Collection" name="export-collection">
          <select
            id="export-collection"
            value={collection}
            onChange={(event) => {
              setCollection(event.target.value as ExportCollection);
              setPage(undefined);
            }}
          >
            {collections.map((value) => (
              <option key={value} value={value}>
                {human(value)}
              </option>
            ))}
          </select>
        </Field>
        <Button variant="secondary" onClick={() => setPage({ number: 1 })}>
          Prepare export
        </Button>
        {page && (
          <Guard query={exported}>
            {exported.data && (
              <div className="flex items-center flex-wrap gap-3">
                <span>
                  Page {page.number} · {exported.data.records.length} records
                </span>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([JSON.stringify(exported.data, null, 2)], {
                        type: 'application/json',
                      }),
                    );
                    const anchor = document.createElement('a');
                    anchor.href = url;
                    anchor.download = 'nexora-' + collection + '-' + page.number + '.json';
                    anchor.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }}
                >
                  Download JSON
                </Button>
                {exported.data.next && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setPage({ after: exported.data?.next ?? undefined, number: page.number + 1 })
                    }
                  >
                    Next export page
                  </Button>
                )}
              </div>
            )}
          </Guard>
        )}
      </Card>
      <Card className="p-5 space-y-4">
        <SectionTitle title="Delete workspace" />
        <p>
          Schedule deletion of the workspace and revoke workspace access. Confirm with your
          password.
        </p>
        <Button
          variant="danger"
          disabled={!workspace.data}
          onClick={() => {
            setDeleteError(undefined);
            setDeleting(true);
          }}
        >
          Delete workspace
        </Button>
        {deleting && (
          <Modal
            title="Confirm workspace deletion"
            onClose={() => {
              if (!deleteBusy) setDeleting(false);
            }}
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (deleteBusy) return;
                const form = event.currentTarget;
                const data = new FormData(form);
                const slug = formText(data, 'slug');
                const password = data.get('password');
                if (typeof password !== 'string') return;
                setDeleteBusy(true);
                setDeleteError(undefined);
                form.reset();
                void adminApi
                  .deleteWorkspace({ slug, password })
                  .then(endSession)
                  .catch(setDeleteError)
                  .finally(() => setDeleteBusy(false));
              }}
            >
              <p>
                Enter the slug <strong>{workspace.data?.slug}</strong> to confirm.
              </p>
              <Field label="Workspace slug" name="slug">
                <input id="slug" name="slug" maxLength={80} required />
              </Field>
              <Field label="Current password" name="password">
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                  required
                />
              </Field>
              {deleteError != null && (
                <ErrorState error={deleteError} retry={() => setDeleteError(undefined)} />
              )}
              <Button type="submit" variant="danger" disabled={deleteBusy}>
                Schedule deletion
              </Button>
            </form>
          </Modal>
        )}
      </Card>
    </div>
  );
}

export function Governance() {
  return useWorkspace().user.role === 'OWNER' ? <GovernanceControls /> : <NoAccess />;
}

function BillingControls() {
  const { toast } = useWorkspace();
  const plans = useRead('billing-plans', adminApi.plans);
  const subscription = useRead('billing-subscription', adminApi.subscription);
  const usage = useRead('billing-usage', adminApi.quotas);
  const invoices = useRead('billing-invoices', adminApi.invoices);
  const refresh = useRefresh();
  const action = useMutation({
    mutationFn: async (value: 'PRO' | 'ENTERPRISE' | 'portal') => {
      const result = value === 'portal' ? await adminApi.portal() : await adminApi.checkout(value);
      if (result.provider === 'local') {
        toast(
          'Local billing session created. Use the local simulator to change subscription state.',
        );
        return;
      }
      const url = result.url ? new URL(result.url) : null;
      const host = value === 'portal' ? 'billing.stripe.com' : 'checkout.stripe.com';
      if (!url || url.origin !== 'https://' + host || url.username || url.password)
        throw new ApiError(
          'INVALID_BILLING_URL',
          'Stripe did not return a trusted session URL.',
          '',
          502,
        );
      window.location.assign(url.href);
    },
  });
  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <SectionTitle title="Subscription" />
        <Guard query={subscription}>
          {subscription.data && (
            <>
              <div className="flex flex-wrap gap-3">
                <Badge>{subscription.data.effectivePlan}</Badge>
                <Badge>{subscription.data.status ?? 'Free plan'}</Badge>
              </div>
              {subscription.data.plan !== subscription.data.effectivePlan && (
                <p>Subscribed plan · {subscription.data.plan}</p>
              )}
              {subscription.data.periodStart && subscription.data.periodEnd && (
                <p>
                  {stamp(subscription.data.periodStart)} – {stamp(subscription.data.periodEnd)}
                </p>
              )}
              {subscription.data.cancelAtPeriodEnd && (
                <p>Cancellation scheduled for the end of the billing period.</p>
              )}
              {subscription.data.graceEndsAt && (
                <p>Grace period ends {stamp(subscription.data.graceEndsAt)}</p>
              )}
            </>
          )}
        </Guard>
        <div className="flex flex-wrap gap-3">
          {subscription.data?.provider && (
            <Button disabled={action.isPending} onClick={() => action.mutate('portal')}>
              Open billing portal
            </Button>
          )}
          <Button variant="secondary" onClick={() => void refresh()}>
            Refresh billing status
          </Button>
        </div>
        {action.isError && <ErrorState error={action.error} retry={() => action.reset()} />}
      </Card>
      <Guard query={plans}>
        <div className="grid gap-4 md:grid-cols-3">
          {plans.data?.map((plan) => (
            <Card key={plan.plan} className="p-5 space-y-4">
              <SectionTitle title={plan.plan} />
              <p>Features · {plan.features.map(human).join(', ') || 'None'}</p>
              <dl>
                {Object.entries(plan)
                  .filter(([key]) => key !== 'plan' && key !== 'features')
                  .map(([key, value]) => (
                    <div key={key} className="flex justify-between gap-2">
                      <dt>{human(key)}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
              </dl>
              {plan.plan !== 'FREE' &&
                subscription.data &&
                (subscription.data.status === null || subscription.data.status === 'CANCELED') && (
                  <Button
                    disabled={action.isPending}
                    onClick={() => {
                      if (plan.plan !== 'FREE') action.mutate(plan.plan);
                    }}
                  >
                    Open test checkout
                  </Button>
                )}
            </Card>
          ))}
        </div>
      </Guard>
      <Card className="p-5">
        <SectionTitle title="Usage quotas" />
        <Guard query={usage}>
          {usage.data && (
            <>
              <p>
                {stamp(usage.data.period.start)} – {stamp(usage.data.period.end)}
              </p>
              <DataTable
                headers={['Metric', 'Used', 'Limit', 'Status']}
                rows={Object.entries(usage.data.metrics).map(([name, metric]) => [
                  human(name),
                  metric.used,
                  String(metric.limit),
                  metric.overLimit ? <Badge tone="orange">Over limit</Badge> : 'Within limit',
                ])}
              />
            </>
          )}
        </Guard>
      </Card>
      <Card className="p-5">
        <SectionTitle title="Invoices" />
        <Guard query={invoices}>
          {invoices.data?.length ? (
            <DataTable
              headers={['Invoice', 'Date', 'Status', 'Due (minor units)', 'Paid (minor units)']}
              rows={invoices.data.map((invoice) => [
                invoice.number ?? invoice.id,
                stamp(invoice.createdAt),
                invoice.status ?? 'Unknown',
                invoice.amountDue + ' ' + invoice.currency.toUpperCase(),
                invoice.amountPaid + ' ' + invoice.currency.toUpperCase(),
              ])}
            />
          ) : (
            <EmptyState title="No invoices" />
          )}
        </Guard>
      </Card>
    </div>
  );
}

export function Billing() {
  return useWorkspace().has('tenant.manage') ? <BillingControls /> : <NoAccess />;
}
