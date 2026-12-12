import type { Operations } from '@nexora/api-client';
import type { createSessionApi } from './session-api';

type Body<K extends keyof Operations> = Operations[K]['input'] extends { body: infer T }
  ? T
  : never;
export type Provider = Operations['IntegrationsController_authorize']['input']['path']['provider'];
export type ExportCollection =
  Operations['GovernanceController_export']['input']['path']['collection'];
export type Preferences = Body<'NotificationsController_updatePreferences'>;
export type Automation = Body<'NotificationsController_createAutomationRule'>;

export function createAdminApi({ perform }: ReturnType<typeof createSessionApi>) {
  return {
    profile: (signal: AbortSignal) =>
      perform((api) => api.request('UsersController_getMe', {}, { signal })),
    updateProfile: (body: Body<'UsersController_updateProfile'>) =>
      perform((api) => api.request('UsersController_updateProfile', { body })),
    workspace: (signal: AbortSignal) =>
      perform((api) => api.request('TenantsController_getCurrent', {}, { signal })),
    rename: (name: string) =>
      perform((api) => api.request('TenantsController_updateCurrent', { body: { name } })),
    removeMember: (membershipId: string) =>
      perform((api) =>
        api.request('MembershipsController_removeMember', { path: { membershipId } }),
      ),
    integrations: (signal: AbortSignal) =>
      perform((api) => api.request('IntegrationsController_list', {}, { signal })),
    authorize: (provider: Provider, redirectUri: string) =>
      perform((api) =>
        api.request('IntegrationsController_authorize', {
          path: { provider },
          query: { redirectUri },
        }),
      ),
    connect: (provider: Provider, body: Body<'IntegrationsController_callback'>) =>
      perform((api) =>
        api.request('IntegrationsController_callback', { path: { provider }, body }),
      ),
    sync: (id: string) =>
      perform((api) => api.request('IntegrationsController_sync', { path: { id }, body: {} })),
    disconnect: (id: string) =>
      perform((api) => api.request('IntegrationsController_disconnect', { path: { id } })),
    unread: (signal: AbortSignal) =>
      perform((api) => api.request('NotificationsController_getUnreadCount', {}, { signal })),
    read: (id: string) =>
      perform((api) => api.request('NotificationsController_markAsRead', { path: { id } })),
    preferences: (signal: AbortSignal) =>
      perform((api) => api.request('NotificationsController_getPreferences', {}, { signal })),
    updatePreferences: (body: Preferences) =>
      perform((api) => api.request('NotificationsController_updatePreferences', { body })),
    automations: (signal: AbortSignal) =>
      perform((api) => api.request('NotificationsController_listAutomationRules', {}, { signal })),
    createRule: (body: Automation) =>
      perform((api) => api.request('NotificationsController_createAutomationRule', { body })),
    enableRule: (id: string, enabled: boolean) =>
      perform((api) =>
        api.request('NotificationsController_setAutomationEnabled', {
          path: { id },
          body: { enabled },
        }),
      ),
    deleteRule: (id: string) =>
      perform((api) =>
        api.request('NotificationsController_deleteAutomationRule', { path: { id } }),
      ),
    digest: (signal: AbortSignal) =>
      perform((api) => api.request('NotificationsController_getDailyDigest', {}, { signal })),
    healthReport: (projectId: string, signal: AbortSignal) =>
      perform((api) =>
        api.request(
          'NotificationsController_getWeeklyProjectHealth',
          { path: { projectId } },
          { signal },
        ),
      ),
    retention: (signal: AbortSignal) =>
      perform((api) => api.request('GovernanceController_retention', {}, { signal })),
    updateRetention: (deletedDocumentRetentionDays: number | null) =>
      perform((api) =>
        api.request('GovernanceController_update', { body: { deletedDocumentRetentionDays } }),
      ),
    exportPage: (collection: ExportCollection, after: string | undefined, signal: AbortSignal) =>
      perform((api) =>
        api.request(
          'GovernanceController_export',
          { path: { collection }, query: { after } },
          { signal },
        ),
      ),
    deleteWorkspace: (body: Body<'GovernanceController_deleteWorkspace'>) =>
      perform((api) => api.request('GovernanceController_deleteWorkspace', { body })),
    plans: (signal: AbortSignal) =>
      perform((api) => api.request('BillingController_plans', {}, { signal })),
    subscription: (signal: AbortSignal) =>
      perform((api) => api.request('BillingController_subscription', {}, { signal })),
    quotas: (signal: AbortSignal) =>
      perform((api) => api.request('BillingController_usage', {}, { signal })),
    invoices: (signal: AbortSignal) =>
      perform((api) => api.request('BillingController_invoices', {}, { signal })),
    checkout: (plan: Body<'BillingController_checkout'>['plan']) =>
      perform((api) => api.request('BillingController_checkout', { body: { plan } })),
    portal: () => perform((api) => api.request('BillingController_portal')),
  };
}
