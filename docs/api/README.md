# API Documentation

- **API Base Versioning:** `/v1` (URI versioning enabled by default; health probes support both `/health/*` and `/v1/health/*`).
- **Swagger UI:** `GET /docs` (when `SWAGGER_ENABLED=true`)
- **OpenAPI JSON:** `GET /docs-json`

## Phase 2 Endpoints

- **Auth (`/v1/auth`)**
  - `POST /v1/auth/register` — Register user (+ optional initial tenant as `OWNER`)
  - `POST /v1/auth/login` — Authenticate and receive JWT (`sub`, `tid`, `iss`, `aud`, `exp`)
  - `POST /v1/auth/switch-tenant` — Switch active tenant context (verified against active membership)
- **Users (`/v1/users`)**
  - `GET /v1/users/me` — Current user profile and active memberships
  - `PATCH /v1/users/me` — Update current user profile (`name`, `avatarUrl`)
- **Tenants (`/v1/tenants`)**
  - `POST /v1/tenants` — Create tenant and assign creator as `OWNER`
  - `GET /v1/tenants/current` — Get current tenant (`tenant.read`)
  - `GET /v1/tenants/:tenantId` — Get tenant by ID (strictly enforces `tenantId === actor.tenantId`)
- **Memberships (`/v1/memberships`)**
  - `GET /v1/memberships` — List memberships for current tenant (`membership.read`)
  - `POST /v1/memberships` — Add user to current tenant (`membership.manage`)
  - `PATCH /v1/memberships/:membershipId/role` — Change member role (`membership.manage`, prevents self-elevation & cross-tenant access)
  - `DELETE /v1/memberships/:membershipId` — Remove member (`membership.manage`, protects last `OWNER`)
- **Audit (`/v1/audit-logs`)**
  - `GET /v1/audit-logs` — List tenant-scoped audit logs (`audit.read`)

## Phase 3 Endpoints

- **Projects (`/v1/projects`)**
  - `POST /v1/projects`, `GET /v1/projects` (cursor pagination), `GET /v1/projects/:projectId`
  - `PATCH /v1/projects/:projectId`, `POST /v1/projects/:projectId/archive`, `POST /v1/projects/:projectId/restore` (optimistic concurrency via `version`)
  - `GET /v1/projects/:projectId/members`, `POST /v1/projects/:projectId/members`, `DELETE /v1/projects/:projectId/members/:userId`
- **Tasks & Dependencies (`/v1/tasks`)**
  - `POST /v1/tasks`, `GET /v1/tasks` (cursor pagination & filters), `GET /v1/tasks/:taskId` (includes subtasks)
  - `PATCH /v1/tasks/:taskId`, `PATCH /v1/tasks/:taskId/assign`, `PATCH /v1/tasks/:taskId/status`, `DELETE /v1/tasks/:taskId` (optimistic concurrency via `version`)
  - `POST /v1/tasks/:taskId/dependencies`, `DELETE /v1/tasks/:taskId/dependencies/:dependencyId`
  - `GET /v1/tasks/:taskId/dependencies` (direct + upstream traversal), `GET /v1/tasks/:taskId/dependents` (direct + downstream traversal)
  - `GET /v1/tasks/:taskId/impact` (downstream impact analysis), `GET /v1/tasks/project/:projectId/topological-order`

## Standardized Error Format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": []
  },
  "meta": {
    "requestId": "...",
    "timestamp": "2026-11-12T15:00:00.000Z",
    "path": "/v1/...",
    "statusCode": 400
  }
}
```

## Backend contract after Phase 13

The generated OpenAPI document also covers comments, activities, documents, meetings, search, integrations, AI usage and budgets, agent runs and approvals, and notifications. Inspect `GET /docs-json` on a running API for the versioned route inventory. Phase 14 keeps the existing HTTP paths. Project-linked meetings enforce project access, stale task mutations return a conflict, and cyclic or duplicate dependency creation returns HTTP 409. Authentication currently issues access tokens only.

## Scheduled jobs

Tenant owners and admins can call GET `/v1/jobs`, GET `/v1/jobs/{id}`, POST `/v1/jobs/{id}/retry` and POST `/v1/jobs/{id}/cancel`. The list accepts `limit` and `offset`. Cross-tenant IDs return 404. Invalid state transitions return 409. Responses omit payloads and lease tokens.

`POST /v1/agents/runs` defaults to deferred execution and returns a queued run ID. Send `defer: false` for synchronous execution. Approving an action on a deferred run queues its continuation. `PUT /v1/notifications/preferences` accepts an IANA `timeZone` and defaults to UTC.

## Project planning

All routes use the active tenant from the authenticated request. Submit, edit, regenerate and apply require project creation, task creation and task update permissions. The requester controls edits and application. Approvers can inspect drafts and must have approval permission plus access to all sources.

| Method and path                                  | Purpose                                                                                                                                                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/v1/project-plans`                         | Queue a brief. Accepts `brief`, indexed `documentIds`, optional `contextProjectId`, offset-aware `deadline` and optional declared owner `candidates`. Returns HTTP 202 with ID and queued version. |
| GET `/v1/project-plans/{id}`                     | Read status, evidence, requirements, critical path, duplicate-work candidates, owner recommendations, preview, approval and application result.                                                    |
| GET `/v1/project-plans/{id}/versions/{version}`  | Inspect an immutable historical draft.                                                                                                                                                             |
| GET `/v1/project-plans/{id}/compare?from=1&to=2` | Compare task changes and identify other sections that changed.                                                                                                                                     |
| PUT `/v1/project-plans/{id}`                     | Submit `{version, content}` to create a new version.                                                                                                                                               |
| POST `/v1/project-plans/{id}/regenerate`         | Queue a new version from the original brief and current authorized source content. Send `{version}`.                                                                                               |
| POST `/v1/project-plans/{id}/approve`            | Approve the current ready version for one hour. Send `{version}`.                                                                                                                                  |
| POST `/v1/project-plans/{id}/apply`              | Apply the current approved version. Send `{version}`. Replays of the same applied version return the original project, milestone task and task IDs.                                                |

Approval covers the exact version, its sources and its preview. Edits and regeneration require fresh approval. A conflicting version, changed source, expired approval or impossible deadline returns HTTP 409. The API exposes terminal generation failures with a classified code. The existing job API provides operator visibility into lease failures and cancellations.

## Workspace intelligence

Routes below use the prefix `/v1/projects/{projectId}/intelligence`. Evidence and aggregate reads require access to the project. Review and mitigation require project write access. A stale snapshot is returned as `stale: true` with the evidence and insights withheld until the next accepted recomputation.

| Method and suffix                    | Behavior                                                                                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/`                              | Project snapshot, signals, risk summary, dependency impacts and current insights                                                                   |
| GET `/impact/{taskId}`               | Downstream task IDs, critical path, milestones, confidence and any estimable schedule impact                                                       |
| GET `/duplicates`                    | Explainable duplicate task, requirement and action-item candidates with review status                                                              |
| PATCH `/insights/{id}`               | Change `status` and record optional `feedback`. `CONFIRMED` applies to duplicate suggestions                                                       |
| POST `/insights/{id}/mitigation`     | Submit `priority`, `dueDate` or `assigneeId` and receive an agent approval ID. The mutation is bound to the task version observed in the insight   |
| POST `/integrations/{integrationId}` | Associate future events from a connected GitHub or Calendar integration with the project. Requires integration management and project owner access |

Use the existing `/v1/agents/approvals/{id}/approve` and `/execute` routes for mitigation. Project-restricted approvals and notifications are filtered through current project access. Confirming a duplicate records the decision. It does not merge or delete records.

## Workspace billing

Tenant owners and admins can use these versioned operations. The tenant comes from the authenticated membership. Billing endpoints return 403 for missing workspace authorization, 409 for incompatible transitions and 503 for unavailable provider operations.

| Method and route                   | Behavior                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/billing/plans`            | Compare feature flags and configurable limits for FREE, PRO and ENTERPRISE.                                                            |
| `GET /v1/billing/subscription`     | Read provider, subscribed and effective plans, status, current period and grace deadline.                                              |
| `GET /v1/billing/usage`            | Read all six counters, limits and over-limit flags. Counters are decimal strings. AI tokens and agent runs use the returned UTC month. |
| `GET /v1/billing/invoices`         | Read up to 25 Stripe test invoices for the mapped customer. Amounts are in the smallest currency unit.                                 |
| `POST /v1/billing/checkout`        | Accepts `{ "plan": "PRO" }` or `ENTERPRISE`. Same-plan requests reuse an open intent.                                                  |
| `POST /v1/billing/portal`          | Create a session for the stored customer. Manage existing Stripe subscriptions here.                                                   |
| `POST /v1/billing/simulate`        | Apply a documented local simulation action. Available with the local provider only.                                                    |
| `POST /v1/billing/webhooks/stripe` | Stripe test webhook. Accepts the raw signed JSON body and the `Stripe-Signature` header.                                               |

A checkout response contains `id`, `url` and `provider`. A local session returns a null URL. The server reports the effective plan after a successful subscription reconciliation. Capacity and feature checks use `WORKSPACE_QUOTA_EXCEEDED` and `FEATURE_NOT_ENTITLED`.

Version 1 billing events on `billing-events` include `billing.subscription_changed`, `billing.payment_failed` and `billing.grace_expired`. They use the existing envelope and the tenant ID as the BILLING aggregate ID. Transition events include the old and new plan and status and the period-end cancellation flag. Grace expiry has an empty payload. The [operations guide](../development/phase-18.md) covers simulation and test-mode Stripe configuration.

## Identity security and workspace governance

| Method and route                                           | Authorization and behavior                                                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/auth/refresh`                                    | Same-site refresh cookie plus exact allowlisted `Origin`. Rotates the credential and returns a short-lived access token.          |
| `GET /v1/auth/sessions`                                    | Bearer token. Lists the caller's active sessions without token material.                                                          |
| `DELETE /v1/auth/sessions/{id}`                            | Bearer token. Revokes only a session owned by the caller.                                                                         |
| `POST /v1/auth/password-reset/request`                     | Accepts `email`. Returns 202 and sends a one-time code to an eligible address.                                                    |
| `POST /v1/auth/password-reset/complete`                    | Accepts `token` and a new `password` of at least 12 characters. Revokes all sessions.                                             |
| `POST /v1/auth/email-verification/request` and `/complete` | Bearer token. Sends a code and consumes it against the authenticated email address.                                               |
| `POST /v1/auth/invitations`                                | Workspace admin. Accepts `email` and `role` (MANAGER, MEMBER or VIEWER).                                                          |
| `POST /v1/auth/invitations/accept`                         | Bearer token. Consumes a code bound to the caller's email and checks membership quota, tenant state and inviter authority.        |
| `GET` or `PATCH /v1/governance/retention`                  | Workspace owner. Set `deletedDocumentRetentionDays` to 7–3650 or null to disable automatic purge.                                 |
| `GET /v1/governance/export/{collection}`                   | Workspace owner. Returns up to 25 records and a UUID cursor. Pass it as `after` for the next page.                                |
| `POST /v1/governance/deletion`                             | Workspace owner. Requires current password and exact workspace `slug`. Suspends the workspace and enqueues irreversible deletion. |
| `POST /v1/integrations/{id}/rotate-encryption`             | Workspace integration admin. Re-encrypts the stored credential under the currently configured key version.                        |

Login and registration continue to return bearer access tokens and also set a refresh cookie. Browser clients should serialize refresh requests and send credentials only from configured same-site origins. Reuse of a previous refresh credential ends its session, including a concurrent refresh from the same browser. Switching tenants invalidates the old workspace binding of the session.

S3 clients must send the returned `requiredHeaders` and exact reserved length when uploading. Signed downloads expire after 120 seconds and request attachment disposition. Existing documents without a scan record require re-confirmation by a project editor before download. Workspace deletion requests publish `governance.deletion_requested` on `governance-events`, with the workspace aggregate ID and scheduled timestamp.

## Browser contracts and dashboard reads

Use `/docs-json` for the OpenAPI contract when Swagger is enabled. The [API integration guide](../frontend/api-integration-guide.md) covers the nine dashboard endpoints, typed client, browser refresh, tenant switching, uploads, pagination and realtime resynchronization.

## Release verification

Project-linked agent runs and approvals require access to the underlying project. Keyword and vector results apply the selected project and applicable document filters before returning results. The [backend release report](../development/backend-release-report.md) records the tested scenarios and measured performance.

Hybrid search retains its exact scoped cosine ranking and case-insensitive substring matching. Phase 21.1 changes candidate retrieval costs without changing request or response shapes. See the [release report](../development/backend-release-report.md).
