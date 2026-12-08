# Phase 20 — Frontend-ready API contracts

## Implemented

- Added nine tenant, project, work, agent and AI dashboard read endpoints. Project summaries use batched task counts and the latest risk analysis. Project detail includes marked milestones, completion, workload, graph nodes and edges, risk history and current intelligence summaries.
- Added assigned work, deadlines, relevant meetings, project-authorized comment mentions and actionable notifications. Added permission-aware run history and pending approval previews. AI summaries use the existing ledger and serialize estimated costs as fixed-decimal USD strings.
- Added scoped cursor, text filter and sorting support to the main domain collections. Preserved legacy offset parameters and response shapes where they already exist.
- Added machine-readable validation details and request correlation to the shared error envelope. Login, registration and refresh return session expiry and identifiers with the access token. Tenant switching rebinds the session and invalidates old client responses.
- Generated request and response schemas for 143 REST operations and an ESM `@nexora/api-client` package from the live OpenAPI contract. CI checks the generated schema and client for drift.
- Added a shared version-1 `workspace.event` invalidation contract alongside legacy Socket.IO events. In-app notifications created through the API notification service queue a recipient-specific invalidation via the existing outbox and Kafka consumer.

## Files

- **API read models and pagination**. `apps/api/src/modules/dashboards/`, `apps/api/src/read-pagination.ts`, `apps/api/src/list-cursor.dto.ts`, `apps/api/src/app.module.ts`
- **Existing domain APIs**. Under `apps/api/src/modules/` use `activity/{activity.controller,activity.service}.ts`, `agents/{agent-executor.service,agents.controller,agents.dto,approval.service}.ts`, `ai/{ai-usage.service,ai.dto}.ts`, `auth/{auth.controller,sessions.service}.ts`, `comments/{comments.controller,comments.dto,comments.module,comments.service}.ts`, `documents/{documents.dto,documents.service}.ts`, `meetings/{meetings.controller,meetings.dto,meetings.service}.ts`, `notifications/{notifications.dto,notifications.service}.ts`, `planning/{planning.controller,planning.service}.ts`, `projects/{projects.dto,projects.service}.ts` and `tasks/{tasks.dto,tasks.service}.ts`
- **Contracts, generation and package**. `apps/api/src/app.setup.ts`, `apps/api/src/openapi/`, `packages/contracts/src/dashboard.contracts.ts`, `packages/contracts/src/error.contracts.ts`, `packages/contracts/src/realtime.contracts.ts`, `packages/contracts/src/index.ts`, `packages/common/src/all-exceptions.filter.ts`, `packages/api-client/`, `scripts/generate-wire-schemas.mjs`, `scripts/generate-api-client.mjs`
- **Realtime and worker**. `apps/realtime/src/realtime.gateway.ts`, `apps/worker/src/consumers/notification-events.consumer.ts`
- **Build and verification**. `package.json`, `pnpm-lock.yaml`, `.github/workflows/ci.yml`, `tests/jest.base.ts`, `tests/unit/api-client.spec.ts`, `tests/unit/notifications-automation-email.spec.ts`, `tests/e2e/dashboards-contracts.e2e-spec.ts`, `tests/e2e/notifications-pipeline.e2e-spec.ts`, `tests/e2e/realtime-websockets.e2e-spec.ts`, `tests/e2e/api-health.e2e-spec.ts`, `eslint.config.mjs`
- **Documentation and setup**. `apps/api/src/modules/README.md`, `.env.example`, `README.md`, `docs/api/README.md`, `docs/architecture/system-overview.md`, `docs/architecture/repository-structure.md`, `docs/frontend/api-integration-guide.md`, this phase record

## Migration

`prisma/schema.prisma` and `prisma/migrations/20261207030000_phase20_read_models/migration.sql` add `tasks.is_milestone` with a false default and backfill Phase 16 plan milestones whose tenant and applied project match. The migration adds compound indexes for assignee task paging and latest risk lookups. New planning applications set the milestone flag. Deploy through the usual Prisma migration command. The migration builds indexes in a transaction, so account for table size and write-lock time when evaluating the deployment window.

## Authorization and event behavior

Dashboard queries apply tenant and project visibility before counting or paging records. Health, intelligence, activity, meetings, approvals and tenant-wide AI usage enforce additional existing permissions. User-specific sections select the current user and filter project references. Dashboard reads use bounded previews and batched queries. Responses use `private, no-store`, with no shared cache. Project detail uses a repeatable-read snapshot. Workspace and personal cards can observe separate commits.

The browser client uses in-memory bearer tokens and the existing HttpOnly refresh cookie. Protected WebSocket delivery revalidates the session, project or task access, and the notification recipient. `notification.in_app_created` is written with the notification. The worker looks up the canonical tenant-owned notification and publishes a minimal hint. Redis Pub/Sub is best effort. On reconnect or `resync.required`, use REST snapshots as described in the [API integration guide](../frontend/api-integration-guide.md).

## Verification

Set `TEST_DATABASE_URL` to a disposable PostgreSQL database and use that URL for `DATABASE_URL` while migrating. Start the repository's Redis, Kafka and PostgreSQL services before live tests.

```powershell
pnpm exec prisma validate --schema=prisma/schema.prisma
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm prisma:migrate:status
pnpm lint
pnpm build
pnpm typecheck
pnpm openapi:check
pnpm test:unit --runInBand
$env:RUN_LIVE_INFRA_TESTS = 'true'
pnpm test:integration --runInBand
Remove-Item Env:RUN_LIVE_INFRA_TESTS
pnpm test:e2e --runInBand
```

| Check                                                | Result                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Prisma validation and generation                     | Passed                                                                                     |
| Deploy and migration status                          | Passed on the isolated test database, with 14 migrations applied and no pending migrations |
| Lint                                                 | Passed                                                                                     |
| Repository-wide format check                         | Failed on 10 earlier-phase Markdown files. Phase 20 files passed.                          |
| Typecheck, build and browser ESM import              | Passed                                                                                     |
| OpenAPI and generated client drift                   | Passed                                                                                     |
| Unit tests                                           | Passed, 184 across 28 suites                                                               |
| Live PostgreSQL, Redis and Kafka integration tests   | Passed, 5 across 2 suites                                                                  |
| End-to-end tests                                     | Passed, 225 across 20 suites, including 4 Phase 20 dashboard and contract scenarios        |
| Production-scale query benchmarks and browser matrix | Unexecuted                                                                                 |

## Limitations

- Ranked hybrid search and legacy administrative collection arrays retain endpoint-specific pagination. Projects, tasks, documents, comments, meetings, agent runs, approvals, notifications and AI usage expose the shared parameters.
- OpenAPI permits open JSON fields for provider callbacks and domain metadata. Those fields remain opaque in the browser client. Legacy monetary fields retain their documented representations.
- Personal meetings use creator and assigned meeting-action relationships. The data model has no attendee roster. Milestones beyond the project preview can be read from the paginated graph. Realtime notification hints cover the API notification outbox path. Clients also refresh REST snapshots to see writes from other processes.
- Production workload benchmarks and browser matrix testing are outside the local verification. No frontend application or screens were created.
