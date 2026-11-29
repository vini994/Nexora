import { z } from 'zod';

export const IntegrationProviderEnum = z.enum(['GITHUB', 'GOOGLE_CALENDAR']);
export type IntegrationProviderType = z.infer<typeof IntegrationProviderEnum>;

export const IntegrationStatusEnum = z.enum(['CONNECTED', 'DISCONNECTED', 'ERROR', 'SYNCING']);
export type IntegrationStatusType = z.infer<typeof IntegrationStatusEnum>;

export const OAuthStatePayloadSchema = z.object({
  tenantId: z.string().uuid(),
  provider: IntegrationProviderEnum,
  nonce: z.string().min(16),
  timestamp: z.number().int().positive(),
  redirectUri: z.string().url().optional(),
});
export type OAuthStatePayload = z.infer<typeof OAuthStatePayloadSchema>;

export const AuthorizeIntegrationQuerySchema = z.object({
  redirectUri: z.string().url().optional(),
});
export type AuthorizeIntegrationQueryDto = z.infer<typeof AuthorizeIntegrationQuerySchema>;

export const OAuthCallbackSchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
  redirectUri: z.string().url().optional(),
});
export type OAuthCallbackDto = z.infer<typeof OAuthCallbackSchema>;

export const SyncIntegrationSchema = z.object({
  fullResync: z.boolean().optional().default(false),
});
export type SyncIntegrationDto = z.infer<typeof SyncIntegrationSchema>;

export const IntegrationDtoSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  provider: IntegrationProviderEnum,
  status: IntegrationStatusEnum,
  externalAccountId: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type IntegrationDto = z.infer<typeof IntegrationDtoSchema>;

// Normalized Calendar Event
export const CalendarEventDtoSchema = z.object({
  id: z.string().uuid().optional(),
  tenantId: z.string().uuid(),
  integrationId: z.string().uuid(),
  externalId: z.string().min(1),
  title: z.string().min(1).max(255),
  description: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  status: z.string().default('confirmed'),
  attendees: z
    .array(
      z.object({
        email: z.string().email(),
        name: z.string().optional(),
        responseStatus: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});
export type CalendarEventDto = z.infer<typeof CalendarEventDtoSchema>;

// GitHub Webhook Schemas
export const GitHubPushPayloadSchema = z.object({
  ref: z.string().min(1),
  before: z.string().optional(),
  after: z.string().optional(),
  repository: z.object({
    id: z.number().or(z.string()),
    name: z.string(),
    full_name: z.string(),
    html_url: z.string().optional(),
  }),
  pusher: z.object({
    name: z.string(),
    email: z.string().optional(),
  }),
  commits: z.array(
    z.object({
      id: z.string(),
      message: z.string(),
      timestamp: z.string().optional(),
      author: z.object({
        name: z.string(),
        email: z.string().optional(),
      }),
      url: z.string().optional(),
    }),
  ),
});
export type GitHubPushPayload = z.infer<typeof GitHubPushPayloadSchema>;

export const GitHubPullRequestPayloadSchema = z.object({
  action: z.string().min(1),
  number: z.number(),
  pull_request: z.object({
    id: z.number().or(z.string()),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.string(),
    html_url: z.string().optional(),
    user: z.object({
      id: z.number().or(z.string()),
      login: z.string(),
      avatar_url: z.string().optional(),
    }),
    merged: z.boolean().optional(),
    created_at: z.string().optional(),
    updated_at: z.string().optional(),
  }),
  repository: z.object({
    id: z.number().or(z.string()),
    full_name: z.string(),
  }),
});
export type GitHubPullRequestPayload = z.infer<typeof GitHubPullRequestPayloadSchema>;

export const GitHubReviewPayloadSchema = z.object({
  action: z.string().min(1),
  review: z.object({
    id: z.number().or(z.string()),
    state: z.string(),
    body: z.string().nullable().optional(),
    submitted_at: z.string().optional(),
    user: z.object({
      id: z.number().or(z.string()),
      login: z.string(),
    }),
  }),
  pull_request: z.object({
    id: z.number().or(z.string()),
    number: z.number(),
    title: z.string(),
  }),
  repository: z.object({
    id: z.number().or(z.string()),
    full_name: z.string(),
  }),
});
export type GitHubReviewPayload = z.infer<typeof GitHubReviewPayloadSchema>;

export const GitHubIssuePayloadSchema = z.object({
  action: z.string().min(1),
  issue: z.object({
    id: z.number().or(z.string()),
    number: z.number(),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.string(),
    html_url: z.string().optional(),
    user: z.object({
      id: z.number().or(z.string()),
      login: z.string(),
    }),
    created_at: z.string().optional(),
    updated_at: z.string().optional(),
  }),
  repository: z.object({
    id: z.number().or(z.string()),
    full_name: z.string(),
  }),
});
export type GitHubIssuePayload = z.infer<typeof GitHubIssuePayloadSchema>;

export const GitHubDeploymentPayloadSchema = z.object({
  action: z.string().optional(),
  deployment: z.object({
    id: z.number().or(z.string()),
    ref: z.string(),
    task: z.string().optional(),
    environment: z.string(),
    creator: z.object({
      login: z.string(),
    }),
    created_at: z.string().optional(),
  }),
  deployment_status: z
    .object({
      id: z.number().or(z.string()).optional(),
      state: z.string(),
      description: z.string().nullable().optional(),
      target_url: z.string().nullable().optional(),
    })
    .optional(),
  repository: z.object({
    id: z.number().or(z.string()),
    full_name: z.string(),
  }),
});
export type GitHubDeploymentPayload = z.infer<typeof GitHubDeploymentPayloadSchema>;

// Domain Event Types
export const INTEGRATION_EVENT_TYPES = {
  GITHUB_REPOSITORY: 'integration.github.repository',
  GITHUB_PULL_REQUEST: 'integration.github.pull_request',
  GITHUB_COMMIT: 'integration.github.commit',
  GITHUB_REVIEW: 'integration.github.review',
  GITHUB_ISSUE: 'integration.github.issue',
  GITHUB_DEPLOYMENT: 'integration.github.deployment',
  CALENDAR_SYNC_COMPLETED: 'integration.calendar.sync_completed',
  CALENDAR_EVENT_UPSERTED: 'integration.calendar.event_upserted',
  CALENDAR_EVENT_DELETED: 'integration.calendar.event_deleted',
  INTEGRATION_STATUS_CHANGED: 'integration.status_changed',
  INTEGRATION_ERROR: 'integration.error',
} as const;

export type IntegrationEventType =
  (typeof INTEGRATION_EVENT_TYPES)[keyof typeof INTEGRATION_EVENT_TYPES];

export interface NormalizedIntegrationEvent<TPayload = unknown> {
  eventType: IntegrationEventType;
  provider: IntegrationProviderType;
  integrationId: string;
  tenantId: string;
  externalResourceId: string;
  sequenceOrTimestamp: number;
  payload: TPayload;
  occurredAt: string;
}
