# NEXORA API integration guide

The REST API is rooted at `/v1`. With `SWAGGER_ENABLED=true`, use `/docs` for Swagger UI and `/docs-json` for the OpenAPI document. The workspace package `@nexora/api-client` uses `fetch`, has no runtime dependencies and ships typed operations generated from this document. Set its origin to a trusted API origin.

```ts
import { NexoraApiClient } from '@nexora/api-client';

const client = new NexoraApiClient({ origin: 'https://api.example.com' });
await client.login({ email, password });
const dashboard = await client.request('DashboardController_tenant', {
  query: { status: 'ACTIVE', limit: 20, sort: 'newest' },
});
const overview = await client.request('DashboardController_project', {
  path: { projectId },
});
```

Applications that use another transport can generate types from the same document. Run `pnpm openapi:generate` after changing contracts. Run `pnpm build` followed by `pnpm openapi:check` to detect drift.

## Frontend workspace

`apps/web` uses the browser client and the existing realtime contract. Put public API/realtime origins in `apps/web/.env.local`, using its environment template. `pnpm dev:web` starts the live connection. `pnpm dev:web:demo` runs the isolated Figma design preview. The [Phase 22.1 record](../development/phase-22.1.md) lists wired and deferred flows.

## Authentication and workspace changes

The live frontend routes users without an active tenant to onboarding. It supports workspace creation and invitation acceptance via the existing endpoints and then rebinds the browser session with the tenant switch operation. Identity email messages carry one-time codes. The browser accepts codes in the recovery, verification and invitation forms. See the [Phase 23 record](../development/phase-23.md).

- Submit credentials to `POST /v1/auth/login` or register with `POST /v1/auth/register`. With a browser, include credentials on these calls so the API can set the refresh cookie. Keep the returned access token in memory and send it in the `Authorization: Bearer` header. The active tenant comes from the session.
- Deploy the browser and API on the same site with HTTPS in staging and production. Add the browser's exact origin to `CORS_ORIGIN`. The refresh cookie is HttpOnly and host-only, uses `SameSite=Strict` and is restricted to `/v1/auth/refresh`. Only the browser sends the cookie and Origin headers.
- Call `POST /v1/auth/refresh` with credentials included on reload or before the access token expires. It rotates the cookie and returns `accessToken`, `sessionId`, `tenantId` and `sessionExpiresAt`. Treat an invalid or revoked session as signed out. The client coalesces refreshes within an instance and serializes them across tabs using Web Locks where supported. Use a single refresh coordinator on browsers without Web Locks. Refresh replay revokes the session family.
- Use `GET /v1/users/me` for the caller's memberships and `POST /v1/auth/switch-tenant` with `{ "tenantId": "<uuid>" }` to switch. The switch rebinds the current session and issues a new access token. Cancel in-flight work, close the old socket, clear user/tenant-specific state, then load the new workspace. The typed client rejects a response from an old workspace. Other tabs sharing the same session should clear their state when a refresh returns a changed tenant.
- `GET /v1/auth/sessions` lists sessions and `DELETE /v1/auth/sessions/{id}` revokes a session. For sign-out revoke the current ID, clear the in-memory token and disconnect the socket. Never log bearer credentials or signed object URLs.

## Projects, tasks and planning

Kanban moves use the task status endpoint with the displayed task version. A conflict causes the client to refetch. Task creation accepts `isMilestone` for milestone creation. An update with `dueDate: null` clears the deadline. The activity list accepts a `projectId` query for a scoped project timeline.

The project brief workflow uses separate API calls for generation, revision, approval and application. Plan and dependency views display the server's critical-path analysis where available. See the [Phase 24 record](../development/phase-24.md).

## Dashboard endpoints

All routes below use `GET /v1/dashboards` plus the listed path. Project access is also required for any project-scoped result or total.

| Path                          | Use                                                                                                                            | Permission                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `/tenant`                     | Paginated project summaries, cross-project task counts, overdue work, high risk, meetings, activity and pending approval count | `project.read`, `task.read`                                |
| `/projects`                   | Page accessible projects with task and health summaries                                                                        | `project.read`, `task.read`                                |
| `/projects/{projectId}`       | Completion, open workload, milestone and graph previews, recent health and current intelligence                                | `project.read`, `task.read`                                |
| `/projects/{projectId}/graph` | Page nodes or edges using `kind=nodes` or `kind=edges`                                                                         | `project.read`, `task.read`                                |
| `/work`                       | Assigned task page, overdue and upcoming work, meetings, unread mentions and actionable notifications                          | `task.read`                                                |
| `/work/tasks`                 | Page assigned tasks                                                                                                            | `task.read`                                                |
| `/agents/runs`                | Authorized run history with status and timing                                                                                  | `agent.execute`                                            |
| `/agents/approvals`           | Pending unexpired approvals eligible for review                                                                                | `agent.approve`                                            |
| `/ai/usage`                   | UTC-month tokens and estimated cost overall and by model                                                                       | `ai.query`, with tenant totals gated by `ai.manage_budget` |

Meeting, activity, risk, intelligence and approval sections honor their domain permissions. Health fields are nullable and intelligence omits stale insights. Personal meetings include meetings created by the caller and meetings with their assigned action items. Personal mentions are generated by submitting `mentionedUserIds` on comment creation. They arrive only for active users able to read that comment's project. The tenant dashboard's project filters affect its project page, with workspace cards remaining scoped to the full accessible workspace. Similarly, filters on the personal work page affect its assigned task page.

Page parameters are `limit` (1â€“50, default 20), `cursor`, and `sort=newest|oldest`. `q` is an optional case-insensitive text filter on supported pages. Projects and work support a status filter. Assigned tasks and agent views accept `projectId` as declared in OpenAPI. Use the returned `nextCursor` with the same filters and ordering until it is null. Restart paging after changing a filter or encountering `INVALID_CURSOR`. Timestamp sorting breaks ties by ID. Changes between page requests can remove a cursor or change the result set.

```http
GET /v1/dashboards/work/tasks?status=IN_PROGRESS&limit=1&sort=oldest
Authorization: Bearer <access token>
```

```json
{
  "items": [
    {
      "id": "f1eff734-9d9c-41c6-ae12-a12d36fb03f3",
      "projectId": "8ed89cc4-b581-4709-936b-8e7dad3406a8",
      "title": "Verify launch readiness",
      "status": "IN_PROGRESS",
      "priority": "HIGH",
      "version": 3,
      "dueAt": "2026-12-09T18:00:00.000Z",
      "assigneeId": "e4aef944-943c-4077-a5b2-b55103d7fb33",
      "parentTaskId": null,
      "isMilestone": false
    }
  ],
  "nextCursor": null
}
```

Dates are ISO-8601 UTC, nullable values are represented with JSON null and enum values are case-sensitive. Pass the current task version through the task mutation contract when updating work. New usage money fields use a decimal string in major units, for example `{ "amount": "0.012340", "currency": "USD" }`. Existing monetary endpoints retain their documented legacy representation.

Existing agent run, approval, notification, meeting and AI usage lists accept optional `cursor`, `q` and `sort` in addition to their legacy pagination. Projects, tasks, documents and comments accept the same filter and sort parameters alongside their cursor. Comments default to oldest first. Jobs, collection arrays and relevance-ranked search retain their existing pagination contracts. Dashboard previews are bounded. Use the underlying list APIs for views that need records beyond preview limits.

## Realtime

Connect a Socket.IO client to the realtime origin with `auth: { token: client.accessToken, tenantId: client.tenantId }`. Wait for `authenticated` with `protocolVersion: 1`. Join needed rooms using `subscribe:project` with `{ projectId }` or `subscribe:task` with `{ taskId }` and check the acknowledgement. Tenant notifications are routed by the current session and recipient.

`workspace.event` is a versioned invalidation hint alongside the existing domain-specific event names. For example:

```json
{
  "version": 1,
  "id": "6ce6418c5ba3e8a1a4f96dfc4f565803457d141a01658f2ab59c32fec7b1fefe",
  "type": "task.updated",
  "tenantId": "f1eff734-9d9c-41c6-ae12-a12d36fb03f3",
  "projectId": "8ed89cc4-b581-4709-936b-8e7dad3406a8",
  "resourceId": "e4aef944-943c-4077-a5b2-b55103d7fb33",
  "resourceVersion": 3
}
```

Use `id` to discard duplicate hints and `resourceVersion`, when present, to ignore older task revisions. Fetch a new REST snapshot on reconnect, when `resync.required` arrives, after mutations and when mounting a view. Register event listeners before subscribing and refetch again if an event arrives during resynchronization. Redis Pub/Sub has no replay cursor. A socket acknowledgement is a subscription result. A hint is never proof a mutation succeeded. Recreate the socket with current credentials after switching tenants or refreshing.

## Documents and object storage

1. Request `POST /v1/documents/upload-url` with `projectId`, `name`, `mimeType` and the file's actual `sizeBytes`. This requires `document.upload` and write access to the project. The response includes the document ID, signed URL and required headers.
2. Send the original `File` with a direct `PUT` to the signed URL and apply the returned headers, including `Content-Type` and `If-None-Match: *`. The browser controls the binary content length. Configure object-storage CORS for this origin, method and these headers. Keep API authorization and refresh credentials off the object-storage request.
3. After a successful transfer, call `POST /v1/documents/{id}/confirm`. Poll the document endpoint to observe scan/processing status. Confirmation does not make a file immediately available.
4. Request `GET /v1/documents/{id}/download-url` once the document is ready. The API checks `document.read` and project visibility before issuing a short-lived signed URL.

The library loads `GET /v1/documents/{id}/chunks` when the extracted-text tab is opened. Use `DELETE /v1/documents/{id}` with `document.delete` and project authorization to remove a document. If PUT succeeded and confirmation failed, retry confirmation using the same reservation. Expired reservations require a new upload.

## Meetings and recordings

Use `GET /v1/meetings` for the authorized list, `POST /v1/meetings` to create, and GET, PATCH or DELETE on `/v1/meetings/{id}` for details and management. Creating a meeting and attaching a recording are separate operations, so a recording error leaves the original meeting available for retry.

1. Request `POST /v1/meetings/{id}/recording/upload-url` with `mimeType` and `sizeBytes`. The endpoint requires `meeting.process` and project write access. Managed uploads support MP3, M4A, WAV, WebM and Ogg audio up to 25 MiB, subject to the deployment file limit.
2. Use the returned headers for a direct PUT and submit `{uploadId}` to `POST /v1/meetings/{id}/recording/confirm`. The API verifies the reservation and object metadata, then enqueues the existing pipeline. The worker checks the audio signature and scanner policy before granting playback access. The API returns `PROCESSING`, then the worker persists `PROCESSED` or `FAILED`.
3. Poll meeting details while processing. The response exposes the persisted summary, timestamped transcript segments in seconds, decisions, risks, and action items. Request `GET /v1/meetings/{id}/recording/playback-url` for a verified managed recording. The short-lived URL carries object access and should stay out of logs and long-lived storage.
4. Use `POST /v1/meetings/{id}/action-items/{actionItemId}/convert-to-task`. Send `projectId` for a meeting with no project. Refresh the meeting and use the persisted action item's `taskId`. The API enforces source access and task creation permission.

External recording links use `POST /v1/meetings/{id}/recording` and the configured recording-origin rules. The repository currently supplies deterministic meeting providers for local development and tests. The opt-in OpenAI mode accepts managed PCM WAV uploads, provides segment timestamps without speaker labels, and requires configured usage rates and scanning. The browser shows an operator-review state after uncertain paid processing.

## Search and collaboration

- `GET /v1/search` uses the optimized hybrid provider with `query`, `entityType`, `mode=hybrid`, `limit` and `offset`. Advance using the response's numeric `nextCursor` as the offset. Treat snippets as plain text. Show source navigation only when the response identifies a supported resource. Queries are debounced and stale requests are cancelled.
- `GET /v1/comments` pages by `entityType` and `entityId`. Submit `parentId` to reply and `mentionedUserIds` to notify authorized recipients. A comment's reaction entries contain the count and the caller's own selection. PUT or DELETE `/v1/comments/{id}/reactions/{emoji}` for `like`, `celebrate` or `heart`. The API enforces both comment and source-resource permissions.
- `GET /v1/activities` serves the authorized timeline. Socket.IO clients join supported project/task rooms or `subscribe:comments` with `{entityType, entityId}`. Comment and reaction hints trigger REST refresh. The browser reconnects and resubscribes after transport interruptions and uses timed refetches where no hint exists. Presence is ephemeral and tenant-scoped. The shared presence payload contains no active resource identifier.

## Errors and invalidation

Phase 26 uses the authenticated RAG, agent and workspace intelligence contracts documented in the [Phase 26 record](../development/phase-26.md). Send up to three `previousQuestions` with the current Copilot prompt and render citations using the returned resource and project identifiers. Approval review should fetch the current request, show the stored parameters and expiration, and let the server enforce the decision. An approved request with `executionMode: DEFERRED` resumes through the backend queue. Read the backend run status for tool progress.

A failed request returns an error envelope and `X-Request-Id`. Use the machine-readable code, display field errors locally, and include the request ID in support reports.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "validation": [{ "field": "limit", "constraints": ["limit must not be greater than 50"] }]
  },
  "meta": {
    "requestId": "22fd00e9-edbd-4825-9d2d-b35f6f87d003",
    "timestamp": "2026-12-07T10:00:00.000Z",
    "path": "/v1/dashboards/projects",
    "statusCode": 400
  }
}
```

The client throws `NexoraApiError` for HTTP failures and `WorkspaceContextChangedError` for responses invalidated by a workspace switch. Refresh once when a session can be renewed. Retrying a mutation requires knowledge that it is idempotent. On 403 or 404 clear affected protected state. On a task version conflict reload the current task. On 429 use `Retry-After` when present. The client exposes it as `NexoraApiError.retryAfter`.

Dashboard responses use `Cache-Control: private, no-store`. Keep any component or query-library state keyed by authenticated user, tenant and filters. Clear it on sign-out, session revocation and tenant switch. There is no shared dashboard cache to invalidate.

## Workspace administration and billing

The Phase 27 [feature mapping](feature-api-mapping.md#phase-27-control-audit) records browser permission gates and supported controls. The [provider setup guide](../development/phase-27-provider-setup.md) documents the exact OAuth and billing return paths. Billing subscription state comes from authorized API reads after server reconciliation. Notification read state and counts reconcile on workspace events, reconnect and scoped refresh.
