# NEXORA engineering handover

**Snapshot:** 13 December 2026 (IST), Phase 28.2 working tree, HEAD `d98615501c09522db1a5f635e4d99d208b481124`. Repository `vini994/Nexora`, local checkout `D:/project/Nexora`. The latest work is in tracked modifications and untracked files. A clone of HEAD alone omits the release remediation. [Current state](CURRENT_STATE.md) · [Deployment checklist](DEPLOYMENT_CHECKLIST.md) · [Repository rules](../../AGENTS.md)

## 1. Product and scope

Nexora gives product and engineering teams one workspace for plans, delivery, team knowledge, meetings, and decisions. It connects evidence from day-to-day work to dependencies, risks and next actions. The defining workflow is a brief becoming a human-approved project plan, downstream risk appearing from new evidence, and a policy-checked mitigation being approved and recorded. Intended users include product managers, engineering leads, contributors and workspace administrators.

The application includes workspace onboarding and RBAC, project/task/Kanban views, dependency impact, threaded collaboration, documents and hybrid search, meeting intelligence, GitHub and Calendar integrations, grounded Copilot, planning, agent approvals, notifications, automation, tenant billing, and governance. A connected local launch has passed using deterministic providers. Full local acceptance, infrastructure readiness and production launch remain NOT READY. The objective is a secure, affordable hosted portfolio deployment with a repeatable demo and honest evidence for each capability.

## 2. System architecture

```mermaid
flowchart LR
  B["React / Vite browser"] -->|"HTTPS REST /v1"| A["NestJS API"]
  B <-->|"Socket.IO, authenticated rooms"| R["NestJS realtime"]
  B <-->|"Signed PUT / GET"| S["Private S3-compatible storage"]
  A --> P["PostgreSQL 16 and pgvector"]
  A -->|"Outbox relay via the running event module"| K["Kafka"]
  K --> W["NestJS worker"]
  W --> P
  A -->|"API job handlers lease work"| P
  W -->|"Worker handlers and schedules"| P
  W --> S
  A --> S
  A --> D["Redis"]
  W --> D
  D <--> R
  R --> P
  A --> E["OpenAI, OAuth providers, Stripe, Resend"]
  W --> E
```

The boundary for durable business state is PostgreSQL. Kafka delivers domain events and Redis supports realtime fanout, presence and shared ephemeral state. Client hints are never authorization. API and worker share storage and configuration where processing crosses processes. The worker is a background process and has no public HTTP UI. API, worker and realtime import `EventsModule`. The relay starts where that module runs outside tests with a nonempty `KAFKA_BROKERS`. It uses PostgreSQL `FOR UPDATE SKIP LOCKED` rather than a standalone relay deployment.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as PostgreSQL
  participant L as Outbox relay
  participant K as Kafka
  participant W as Worker
  participant D as Redis
  participant R as Realtime
  B->>A: Tenant-scoped mutation
  A->>P: Commit domain write and outbox row
  A-->>B: Committed result
  L->>P: Claim pending event
  L->>K: Publish persisted event ID
  L->>P: Record publication
  K->>W: Consume and deduplicate
  W->>P: Commit eligible projection and marker
  W->>D: Publish scoped hints on applicable paths
  D->>R: Deliver hint
  R->>P: Revalidate protected delivery
  R-->>B: Versioned invalidation hint
  B->>A: Refetch authorized state
```

### Runtime and dependency baseline

Lockfile resolutions, distinct from manifest ranges. Node engine is ≥22 and README recommends ≥22.12. The benchmark used Node 24.13.0 on Windows. pnpm is pinned at 10.34.9. TypeScript 5.9.3, NestJS core 11.2.9, Swagger 11.4.8, Prisma and client 6.19.3, KafkaJS 2.2.4, ioredis 5.11.1, Socket.IO 4.8.x (4.8.3 and 4.8.4 in the lock), AWS S3 client 3.1168.0, OTel SDK Node 0.301.1, React 19.2.4, Vite 8.1.7, React Router 7.18.7, TanStack Query 5.108.7, Jest 29.7.0 and Playwright 1.65.2. Compose images are `pgvector/pgvector:pg16`, `redis:7-alpine`, `apache/kafka:3.9.0`, and Kafka UI. These are development services. There is no checked-in application container or production deployment stack in this snapshot.

### Workspace packages

| `packages/<name>` | Responsibility and entry point                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-client`      | Browser-only fetch client in `src/index.ts`, generated `src/operations.generated.ts`.                                                         |
| `contracts`       | Shared auth, DTO-related wire types, events, error codes, search, AI and realtime contracts in `src/*.contracts.ts`.                          |
| `auth`            | `src/jwt-auth.guard.ts`, `rbac.guard.ts`, `auth.decorators.ts`, `token.service.ts`, permission and role seeding.                              |
| `config`          | `src/env.schema.ts`, `config.module.ts`, shared environment validation and service injection token.                                           |
| `common`          | Shared Nest and general utilities used by runtime applications.                                                                               |
| `database`        | `src/prisma.service.ts`, `outbox.service.ts`, `background-jobs.service.ts`, `entitlement.service.ts`, `ai-meter.service.ts`.                  |
| `events`          | `src/kafka-event-bus.ts`, outbox relay, idempotency, retry and dead-letter handling.                                                          |
| `redis`           | Shared Redis client and availability integration.                                                                                             |
| `observability`   | Structured logging, request correlation and optional OpenTelemetry.                                                                           |
| `storage`         | Storage interface, `src/s3-storage.service.ts`, memory storage and tenant-partitioned keys.                                                   |
| `search`          | `src/providers/postgres-search.provider.ts`, `src/fusion/rank-fusion.ts`, embedding providers and passthrough reranker.                       |
| `intelligence`    | Generation, runtime provider selection, budget-compatible AI interfaces, meeting helpers and deterministic local planner in `src/providers/`. |
| `integrations`    | GitHub and Calendar under `src/providers/`; OAuth state, encryption, email and automation.                                                    |

## 3. Navigation

```text
apps/
  api/src/{main.ts,app.setup.ts,app.module.ts,health/,openapi/,modules/}
  worker/src/{main.ts,consumers/,services/}
  realtime/src/{main.ts,realtime.gateway.ts,realtime-auth.service.ts,presence.service.ts,redis-io.adapter.ts}
  web/src/{main.tsx,app/,features/,shared/,client/,demo/,index.css}
  web/tests/                     # Playwright contracts, Figma and live harnesses
packages/                        # Shared packages listed above
prisma/{schema.prisma,migrations/}
scripts/                         # Contract generation, release gate, benchmark, seed and recovery
tests/{unit,integration,e2e,load}/
design-reference/                # Tracked Figma Make source, separate Vite project
docs/{architecture,development,frontend,runbooks,handover}/
.github/workflows/ci.yml
docker-compose.yml
```

REST uses URI versioning, DTO validation, central error handling and correlation IDs. HTTP and Swagger setup live in `apps/api/src/app.setup.ts`. `apps/api/src/openapi/public-openapi.ts` builds the public contract. Start the API with Swagger enabled to retrieve **`http://localhost:3000/docs-json`**. The committed browser artifact is TypeScript in `packages/api-client/src/operations.generated.ts`. Regenerate with `pnpm openapi:generate` and verify with `pnpm openapi:check`. [Frontend integration guide](../frontend/api-integration-guide.md)

## 4. Backend map and behavioral boundaries

For rows below, paths in the second column are relative to **`apps/api/src/modules/`** unless explicitly rooted. Controller and DTO changes belong with their existing domain. Expand evidence from the domain's E2E tests and corresponding phase record before modifying it.

| Domain                 | Entry points                                                                                                                                                                                                                                              | Behavior, persistence and evidence                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth and recovery      | `auth/auth.controller.ts`, `auth/auth.service.ts`, `auth/sessions.service.ts`, `auth/identity.controller.ts`, `auth/identity.service.ts`                                                                                                                  | Registration and login create a persistent `AuthSession`; digested `RefreshCredential` rotates atomically. Replays revoke the family. Browser refresh uses an HttpOnly host-only cookie and Origin validation. `IdentityChallenge` stores digests and expiry for verification, recovery and invited membership. Recovery revokes old sessions. Live memory-mail identity flows passed in 28.2. |
| Tenant and RBAC        | `tenants/tenants.controller.ts`, `memberships/memberships.controller.ts`, `projects/project-authorization.service.ts`, `packages/auth/src/rbac.guard.ts`                                                                                                  | Bearer JWT plus live session/membership checks. `Tenant`, `User`, `Membership`, roles and permissions establish context. `ProjectMember` scopes project resources. Protect relationships, caches and payloads, including derived aggregates.                                                                                                                                                   |
| Projects and DAG       | `projects/projects.controller.ts`, `projects/projects.service.ts`, `tasks/tasks.controller.ts`, `tasks/tasks.service.ts`, `tasks/dependency-graph.ts`                                                                                                     | Tenant/project resource checks, scoped membership, archive/restore and dependency relationships. `Task.version` supports optimistic updates. Dependency creation checks for cycles and protects concurrent writers. Milestone views derive from milestone tasks. Real two-user Kanban conflict, rollback and reload passed.                                                                    |
| Collaboration          | `comments/comments.controller.ts`, `comments/comments.service.ts`, `activity/activity.controller.ts`; `apps/worker/src/consumers/activity-events.consumer.ts`                                                                                             | Tenant and entity authorization for `Comment`, `CommentReaction` and `Activity`. Reply parents share entity and tenant; events support mentions, activity and Redis hints. Live two-user replies and reactions passed.                                                                                                                                                                         |
| Events and scheduling  | `jobs/jobs.controller.ts`, `jobs/jobs.service.ts`, `jobs/scheduled-notifications.service.ts`; `packages/database/src/{outbox,background-jobs}.service.ts`; `packages/events/src/kafka-event-bus.ts`; `apps/worker/src/services/scheduled-jobs.service.ts` | `OutboxEvent`, `ProcessedEvent`, `DeadLetterEvent` and `BackgroundJob` store durable work, attempts and leases. API and worker have designated handlers. Atomic claim, expiration and retry enforce idempotence where supported. Crash after publication can duplicate delivery, so effects need transactional markers or provider reconciliation.                                             |
| Documents              | `documents/documents.controller.ts`, `documents/documents.service.ts`; `apps/worker/src/consumers/document-events.consumer.ts`, `apps/worker/src/services/document-processor.service.ts`, `document-scan.service.ts` in the same services folder          | Reserve, signed PUT, confirm and enqueue. Worker checks type, size and scan policy before extraction and indexing `DocumentChunk`. Private signed reads are scoped. 28.1 fixed the S3 SDK empty-body checksum on presigning while keeping signed size and no-overwrite conditions. Local S3-compatible transfers passed.                                                                       |
| Search                 | `search/search.controller.ts`, `search/search.service.ts`; `packages/search/src/providers/postgres-search.provider.ts` and `fusion/rank-fusion.ts`                                                                                                        | Current object and project authorization before response assembly; lexical and vector candidates fuse via RRF with passthrough reranking. PostgreSQL filters vector candidates before limiting them, parses the query vector once and uses exact cosine in representative plans. Current lexical substring branches benefit from partial trigram GIN indexes. No shared results cache.         |
| Integrations           | `integrations/integrations.controller.ts`, `integrations/integrations.service.ts`; `packages/integrations/src/providers/{github,calendar}/`; `apps/worker/src/consumers/integration-events.consumer.ts`                                                   | One-time OAuth state bound to user and tenant via `OAuthAttempt`; server exchanges codes, encrypts tokens, authenticates ingress, and records `IntegrationWebhookDelivery`. Sync updates scoped `Integration` / `CalendarEvent` and activity. Live provider exchange is deferred.                                                                                                              |
| Meetings               | `meetings/meetings.controller.ts`, `meetings/meetings.service.ts`; `apps/worker/src/consumers/meeting-events.consumer.ts`                                                                                                                                 | Recording admission and signed playback, queue by recording identity, generate `Transcript` and `TranscriptSegment`, decisions, risks and `MeetingActionItem`. Authorized conversion invokes task behavior; old processing cannot supersede the new recording. Local deterministic meeting flow verified.                                                                                      |
| RAG and usage          | `ai/ai.controller.ts`, `ai/context.service.ts`, `ai/rag.service.ts`, `ai/ai-usage.service.ts`, `ai/project-risk.service.ts`; `packages/database/src/ai-meter.service.ts`                                                                                  | Authorized retrieval, evidence-bearing bounded prompts, response citations, usage records and budget controls. Current UI keeps bounded context in memory, and the API has no streaming conversation contract. Hosted quality is deferred.                                                                                                                                                     |
| Planning               | `planning/planning.controller.ts`, `planning/planning.service.ts`, `planning/plan-generation.service.ts`, `planning/planning-source.service.ts`                                                                                                           | API jobs validate LLM structure, source revisions and dependencies, present duplicates and preview writes. `ProjectPlanVersion` tracks content and review. Application rechecks exact approval, dependencies and permissions under a lock, then commits project/task changes, audit and outbox together.                                                                                       |
| Proactive intelligence | `workspace-intelligence/workspace-intelligence.controller.ts`, `workspace-intelligence/recompute.service.ts`, `workspace-intelligence/duplicates.service.ts`; `apps/worker/src/consumers/workspace-intelligence.consumer.ts`                              | Persisted envelope checks, project revisions, debouncing and stale job rejection. `WorkspaceSignal`, `WorkspaceInsight` and `WorkspaceIntelligence` store evidence and lifecycle. Uses Phase 10 risk service and deterministic dependency impact. No automatic merge.                                                                                                                          |
| Agents and approvals   | `agents/agents.controller.ts`, `agents/planner.service.ts`, `agents/agent-executor.service.ts`, `agents/policy.engine.ts`, `agents/tool.registry.ts`, `agents/approval.service.ts`                                                                        | `AgentRun`, `AgentAction`, `AgentApproval` join exact action, review and execution. Tools validate inputs and policy; execution rechecks access, approval expiry and integrity. Local mitigation was demonstrated. External action transports and uncertain-send reconciliation remain gaps.                                                                                                   |
| Notifications          | `notifications/notifications.controller.ts`, `notifications/notifications.service.ts`, `notifications/digests/digest.service.ts`; `apps/worker/src/consumers/notification-events.consumer.ts`                                                             | Persist and deduplicate inbox/delivery, respect `NotificationPreference`, run scoped automation and timezone-aware digest jobs. `packages/integrations/src/email/` has memory, console, Resend and fail-closed SMTP adapter.                                                                                                                                                                   |
| Billing                | `billing/billing.controller.ts`, `billing/billing.service.ts`; `packages/database/src/entitlement.service.ts`, `ai-meter.service.ts`                                                                                                                      | `BillingAccount` snapshots plan/status, `BillingReceipt` deduplicates ingress, reconciliation rereads provider state. RBAC is separate from entitlement enforcement. Quota writes serialize using tenant advisory locks and AI reservations. Local simulation passed. Stripe sandbox is deferred and live keys are rejected.                                                                   |
| Audit and governance   | `audit/audit.controller.ts`, `audit/audit.service.ts`, `governance/governance.controller.ts`, `governance/governance.service.ts`                                                                                                                          | Tenant-scoped, permissioned `AuditLog` with redaction; retention and authorized paged export; deletion uses durable orchestration. Audit list has a capped limit and no cursor. `docs/architecture/threat-model.md` covers security boundaries and residual risks.                                                                                                                             |
| Dashboard              | `dashboards/dashboard.controller.ts`, `dashboards/dashboard.service.ts`, `dashboards/dashboard-agent.service.ts`                                                                                                                                          | Server-computed, permission-filtered tenant/project/personal views and agent summaries. Bounded previews and batched queries. No shared actor-dependent response cache.                                                                                                                                                                                                                        |

## 5. Database and migration model

```mermaid
erDiagram
  TENANT ||--o{ MEMBERSHIP : owns
  USER ||--o{ MEMBERSHIP : joins
  USER ||--o{ AUTH_SESSION : authenticates
  AUTH_SESSION ||--o{ REFRESH_CREDENTIAL : rotates
  TENANT ||--o{ PROJECT : owns
  PROJECT ||--o{ PROJECT_MEMBER : authorizes
  PROJECT ||--o{ TASK : contains
  TASK ||--o{ TASK_DEPENDENCY : links
  TENANT ||--o{ COMMENT : scopes
  COMMENT ||--o{ COMMENT_REACTION : records
  TENANT ||--o{ DOCUMENT : owns
  DOCUMENT ||--o{ DOCUMENT_CHUNK : indexes
  TENANT ||--o{ MEETING : owns
  MEETING o|--o| TRANSCRIPT : references
  MEETING ||--o{ MEETING_ACTION_ITEM : proposes
  TENANT ||--o{ PROJECT_PLAN : drafts
  PROJECT_PLAN ||--o{ PROJECT_PLAN_VERSION : versions
  PROJECT ||--o{ WORKSPACE_INSIGHT : tracks
  TENANT ||--o{ AGENT_RUN : owns
  AGENT_RUN ||--o{ AGENT_ACTION : plans
  AGENT_RUN ||--o{ AGENT_APPROVAL : reviews
  TENANT ||--o| BILLING_ACCOUNT : subscribes
  TENANT ||--o{ NOTIFICATION : delivers
  TENANT ||--o{ AUDIT_LOG : audits
  TENANT ||--o{ OUTBOX_EVENT : publishes
  TENANT ||--o{ BACKGROUND_JOB : schedules
```

The diagram is grouped around ownership. Check optional and unique Prisma relations before changing cardinality. `TaskDependency` has two task endpoints, comments have polymorphic entity identifiers, and `AgentApproval.actionId` is an optional reference field alongside the run relation. Critical relationships use composite tenant-aware keys, in addition to live query permissions. Unique event/subscriber and provider delivery identities prevent replay effects. `Task.version` and expected version predicates protect task writes. Jobs use an expiring lease and guarded state transitions. Privileged plan, billing and governance writes couple audit/state/outbox with their transaction where implemented. PostgreSQL RLS was assessed but is not deployed.

There are **16 SQL migrations** from `20261112145616_init_infrastructure` through `20261210150000_phase25_workspace_collaboration`. Early schema covers auth, tasks, comments, outbox, documents and pgvector. Phase 14 reconciles intermediate domains. Phases 15–20 add job, planning, intelligence, billing, security and read-model work. Phase 21.1 adds partial trigram indexes and Phase 25 collaboration constraints. The vector extension migration creates an HNSW cosine index and English full-text GIN indexes. The measured current vector plan uses exact scoped top-N. Full-text indexes do not accelerate arbitrary substring filters. Use tenant-leading indexes and measure with `EXPLAIN (ANALYZE, BUFFERS)` on disposable representative data.

Phase 28.1 validated empty and populated migration rehearsals. No current production database or deployment migration status has been verified. Use `pnpm prisma:migrate:status` against the intended target. Never reset an existing database. Back up and restore-test before changes, check permissions for extensions, and evaluate index-build locks. Do not migrate by running destructive dev/reset commands on hosted data. [Migration runbook](../runbooks/database-migrations.md) · [Phase 14 relationship audit](../development/phase-14-audit.md)

## 6. Frontend

- **Design reference.** `design-reference/` is a tracked standalone Figma Make export, with its own lockfile and Vite setup. Use [inventory](../frontend/figma-design-inventory.md) and [mapping](../frontend/feature-api-mapping.md) before altering styling. Compare the shell, navigation, dashboard, project/board and editors, library, meeting views, agent, intelligence, planning, settings and all dialog/drawer states at matching viewport sizes. Preserve original responsive layout, typography, themes, animation and interaction behavior.
- **Boot and routing.** `apps/web/src/main.tsx` mounts `app/App.tsx`, which owns routes, and `app/Shell.tsx`, which owns startup, protected navigation, workspace switching, session and the application layout. `app/Identity.tsx` contains verification, password recovery, invites and onboarding. Routes cover the dashboard, projects and tabs, tasks, activity, plan drafts, library and meetings, agents, notifications, automation and settings. `shared/ui.tsx`, `shared/query-states.tsx` and `index.css` are shared presentation boundaries.
- **Production feature modules.** `features/Projects.tsx` and `ProjectTools.tsx` own project/task workflows, optimistic versions and dependencies. `Planning.tsx`, `Library.tsx`, `Collaboration.tsx`, `Intelligence.tsx`, `Connections.tsx`, `Admin.tsx`, `WorkspaceAdmin.tsx` and `Dashboard.tsx` render the corresponding live features. Follow the existing labels, conditional actions and empty/loading/error/access-denied states when adding controls.
- **Client boundary.** `client/runtime.ts` selects live or explicit demo; `client/live-api.ts` and the domain adapters use the typed REST contract. `client/session-api.ts` handles browser session/token coordination and refresh. `shared/state.ts` and the shell partition query state by actor/workspace, cancel and clear obsolete state on switches, and rehydrate data. Keep credentials out of Vite and respect server errors, including version conflicts and forbidden scopes.
- **Realtime.** `client/realtime.ts` validates `workspace.event`, handles `resync.required`, and drives invalidation. Gateway `subscribe:project`, `subscribe:task`, `subscribe:comments`, heartbeat and room/user checks keep subscriptions scoped. Reconnect uses authorized REST snapshots and renewed subscriptions. Existing reconnect handling is implemented, while the broader live failure matrix is incomplete.
- **Mock boundary.** `src/demo/` drives the Vite development `demo` mode only. The define in `apps/web/vite.config.ts` requires serving in that mode and disables demo on build/preview. Browser fixtures and deterministic local providers are test facilities. Copilot context is in memory, audit history is bounded, and provider-driven screens require actual credentials to complete end-to-end.

## 7. Critical execution sequences

### Identity, project/tasks and dependency updates

```mermaid
sequenceDiagram
  participant W as Web shell / feature
  participant A as API
  participant P as PostgreSQL
  W->>A: Register, create or accept workspace
  A->>P: Store user, challenge, session, workspace and membership as applicable
  A-->>W: Access and browser refresh context
  W->>A: Switch tenant and load authorized dashboard
  A->>P: Validate session and active membership
  W->>A: Create project, then task
  A->>P: Scope parent and assignee, enforce quota, save and enqueue outbox
  W->>A: Update task with version or add/remove a dependency
  A->>P: Check expected version or serialize graph check
  A-->>W: Committed response, version conflict, or rejected graph
```

1. The identity challenge is delivered through the configured transport and consumed once. Recovery revokes sessions. Switching renews scope and clears obsolete client state.
2. Project/task writes use the active tenant and project access. A conflict restores optimistic UI state and reloads the current version.
3. Dependency writes validate both endpoints, check cycle constraints, and publish the committed effect. The graph, critical path and downstream view are calculated from authorized state.

### Documents, meetings and the grounded assistant

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant S as Object storage
  participant P as PostgreSQL
  participant K as Kafka
  participant W as Worker
  B->>A: Reserve document or recording
  A-->>B: Private short-lived PUT URL and required headers
  B->>S: Signed binary PUT
  B->>A: Confirm upload
  A->>P: Confirm admission and write outbox
  P-->>K: Relay publishes processing event
  K->>W: Document or meeting event
  W->>S: Read admitted bytes
  W->>P: Save extraction or transcript, derived entities and status
  B->>A: Search, convert a meeting action item, or Copilot query
  A->>P: Resolve tenant and project-authorized content or perform task write
  A-->>B: Ranked results, task link or grounded answer with citations
```

1. Document widths, type and security checks occur at admission and worker processing. Download/playback issues another authorized signed URL.
2. The meeting processor keys work to the current recording and persists transcript segments, summary, decisions, risks and action items. Conversion is an authorized task mutation.
3. RAG resolves candidate evidence using permissions, bounds prompt context and AI usage, then maps citations back to accessible entities. Follow-up text lives in browser memory.

### Brief, blocker and human-approved agent action

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as PostgreSQL / jobs
  participant L as LLM
  participant W as Intelligence worker
  B->>A: Submit brief with authorized source references
  A->>P: Save draft and generation job
  A->>L: Generate structured plan in job handler
  A->>P: Save validated version, previews and source references
  B->>A: Review, approve exact version and apply
  A->>P: Revalidate and commit project, tasks, graph and outbox
  B->>A: Comment reports a blocker
  W->>P: Resolve event and queue debounced revision
  A->>P: Persist authorized downstream impact and insights
  B->>A: Submit mitigation goal, then approve proposed tool action
  A->>P: Validate policy, approval and live permissions, commit effect and audit
```

1. Format and relationship validation protect plan output before it is offered for approval. Draft editing creates a separate version and stale approvals are rejected.
2. The blocker consumer resolves the canonical project and ignores stale recomputations. Insights retain human review and feedback. Recommendations do not directly mutate records.
3. The Command Center renders persisted run/action states. Reviewers approve exact parameters and risk, and the executor rechecks approval and permission immediately before side effects.

### Realtime recovery and notification delivery

```mermaid
sequenceDiagram
  participant W as Worker / API job
  participant P as PostgreSQL
  participant D as Redis
  participant R as Realtime
  participant B as Browser
  participant E as Email provider
  W->>P: Idempotently persist notification or delivery state
  W->>D: Publish scoped inbox or resource hint
  D->>R: Pub/sub event
  R->>P: Check active session and authorization
  R-->>B: workspace.event or resync.required
  B->>B: Invalidate scoped query and renew subscriptions on reconnect
  W->>E: Optional delivery using provider support and stable idempotency
  W->>P: Reconcile delivery result
```

Timezone schedules and cooldowns run through persisted jobs and preferences. Treat realtime as a hint and recover from REST. Treat ambiguous email outcomes as reconciliation work, especially after the Resend idempotency window.

### OAuth and billing

```mermaid
sequenceDiagram
  participant B as Settings browser
  participant A as API
  participant P as PostgreSQL / jobs
  participant O as GitHub or Google
  participant S as Stripe sandbox
  B->>A: Request OAuth authorization
  A->>P: Store bound OAuth attempt
  B->>O: Consent and frontend redirect
  B->>A: Exchange code and one-time state
  A->>O: Server token exchange
  A->>P: Store encrypted credentials, schedule sync
  B->>A: Request entitled sandbox checkout or portal
  A->>S: Create server-owned session
  S-->>A: Signed webhook
  A->>P: Persist deduplicated receipt and reconcile job
  A->>S: Read canonical subscription
  A->>P: Commit subscription snapshot, entitlement state and audit
```

Provider consent and checkout redirects are UI handoffs. Only verified OAuth state or signed reconciliation updates business state. Integration synchronization and billing require actual provider acceptance before production.

## 8. Phase history

Status reflects the demonstrated scope, with current residuals noted. For early phases the release matrix and schema are the consolidated source, because Git history is grouped into three large commits. For Phase 14 onward see the corresponding files in [development records](../development/).

| Phase | Objective and implemented location                                             | Evidence/status                                                                                      |
| ----- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| 0     | Workspace, shared libraries, Compose                                           | VERIFIED in 28.1.                                                                                    |
| 1     | API, worker, health and telemetry, `apps/`, `packages/observability`           | PARTIAL. Startup and infrastructure verified; collector delivery open.                               |
| 2     | Tenant identity and roles, `auth/`, `tenants/`, `memberships/`                 | VERIFIED locally in auth E2E and browser.                                                            |
| 3     | Projects, tasks and DAG, `projects/`, `tasks/`                                 | VERIFIED locally including version conflict.                                                         |
| 4     | Comments, activity and realtime, `comments/`, `activity/`, realtime app        | VERIFIED locally with two browsers.                                                                  |
| 5     | Outbox, events, idempotence and DLQ, `packages/events`                         | VERIFIED locally under duplicate and recovery checks; multi-node behavior unverified.                |
| 6     | Documents, admission, extraction, `documents/`, storage package                | VERIFIED on private local S3-compatible storage.                                                     |
| 7     | pgvector, lexical retrieval and decisions, search package                      | VERIFIED locally, provider quality separate.                                                         |
| 8     | Recording, transcription and meeting intelligence, `meetings/` and worker      | PARTIAL. Deterministic local flow verified; hosted transcription deferred.                           |
| 9     | GitHub and Calendar OAuth, `integrations/`                                     | PARTIAL. Missing credential states and local tests passed; consent/sync deferred.                    |
| 10    | RAG, risk, metering, `ai/`                                                     | PARTIAL. Grounding and budgets verified locally; hosted behavior deferred.                           |
| 11    | Agent registry, plans and execution, `agents/`                                 | PARTIAL. Local tools verified; external transports incomplete.                                       |
| 12    | Approval exactness, expiry and replay protection, `agents/approval.service.ts` | VERIFIED locally through agent security plus demo.                                                   |
| 13    | Inbox, automation and digests, `notifications/` and worker                     | PARTIAL. Local flow verified; SMTP absent and external mail pending.                                 |
| 14    | Stabilization and scoped relationships                                         | VERIFIED in local migration, authorization and concurrency checks.                                   |
| 15    | Durable jobs and deadlines                                                     | VERIFIED in job suites and isolated crash tests.                                                     |
| 16    | Brief decomposition and approved application, `planning/`                      | VERIFIED locally for versioned workflow; hosted model assessment deferred.                           |
| 17    | Proactive intelligence and duplicate review, `workspace-intelligence/`         | PARTIAL. Local evidence-backed transitive risk passed; hosted diversity unverified.                  |
| 18    | Entitlements and subscription lifecycle, `billing/`                            | PARTIAL. Local states and reconciliation tests passed; sandbox deferred.                             |
| 19    | Security and data governance, `governance/`, `auth/` and upload scanner        | PARTIAL. Local access and adversarial suites passed; hosted storage/scanner evidence open.           |
| 20    | Read models, client and realtime wire contracts                                | VERIFIED for covered contracts; audit paging remains outside current API.                            |
| 21    | Full backend quality gate and benchmark                                        | FAILED initial latency gate. Other verification recorded in backend release report.                  |
| 21.1  | Targeted hybrid search remediation                                             | VERIFIED. Three comparable runs under threshold, 18/18 gate.                                         |
| 22.0  | Inventory and feature/API mapping                                              | IMPLEMENTED; exhaustive live control coverage incomplete.                                            |
| 22.1  | Imported Figma React UI, architecture, contracts                               | VERIFIED for 35 states at two viewports; animation timing and authenticated variations remain open.  |
| 23    | Browser auth, onboarding and dashboards                                        | VERIFIED for targeted local workflows including 28.2 recovery; credentialed email separate.          |
| 24    | Projects, Kanban, DAG and planning UI                                          | VERIFIED for covered contracts, real version conflict and approved plan demo.                        |
| 25    | Knowledge, meetings, search and collaboration UI                               | VERIFIED for signed local uploads, processing and two-user events.                                   |
| 26    | Copilot, risk, agents, approvals and usage UI                                  | PARTIAL. Local workflow verified; persistent conversation and streaming unavailable.                 |
| 27    | Admin, providers, notifications, billing and governance UI                     | PARTIAL. Local settings and permissions verified; full audit paging and providers remain open.       |
| 28    | Connected product launch and full-stack verification                           | PARTIAL. Demo and parity passed; initial cumulative run was 12/18.                                   |
| 28.1  | Remediate search, uploads and cumulative gate                                  | VERIFIED for scoped gate and live operations. S3 presigning fix verified with RustFS.                |
| 28.2  | Local readiness and explicit provider deferral                                 | PARTIAL. Targeted tests and live identity recovered; all three readiness decisions remain NOT READY. |

## 9. Latest release status and blocker triage

The latest [full-stack release report](../development/full-stack-release-report.md), [Phase 28.2 record](../development/phase-28.2.md) and [matrix](../development/phase-28-matrix.md) still apply. Current source confirms a bounded audit endpoint and fail-closed SMTP; frontend and gateway implement reconnect and fallback but coverage is incomplete. No later remediation commit or evidence was found.

| Priority/type                | Confirmed problem, repro or cause                                                                                                                                                                                                                                             | Targeted fix and acceptance                                                                                                                                                                                                                                                                                                                      | Owner                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| P0 local evidence            | Live control coverage is incomplete. Read the rows still PARTIAL in the matrix, then compare `apps/web/tests/phase-28-live.mjs`, `phase-281-operations.mjs`, `phase-282-acceptance.mjs` and `phase-25-live.mjs`. Contract fixtures and visual parity cover a different layer. | Make a compact control-to-live-test checklist. Start with restricted data variants, error/retry, session and administrative mutations. Check response, real persistence, authorization and reload with isolated services.                                                                                                                        | Agent                                         |
| P0 realtime verification     | Basic two-browser, subscription permission and session tests exist. Recovery across reconnect, Redis disruption and membership change still needs a broader live browser run. Source `apps/realtime/src/realtime.gateway.ts` and `apps/web/src/client/realtime.ts`.           | Disconnect/reconnect sockets, commit work during outage and verify authorized REST convergence plus restored subscriptions. Revoke membership while disconnected and verify restricted socket events and REST reads remain denied.                                                                                                               | Agent                                         |
| P1 local contract            | Audit browsing has only `limit` (default 50, max 100) at `GET /v1/audit-logs`. Generate more rows than the selected limit and inspect `LiveAudit` in `apps/web/src/features/Admin.tsx`. There is no continuation contract.                                                    | Add backward-compatible stable cursor pagination via `audit.controller.ts`, `audit.service.ts` and `apps/web/src/client/admin-api.ts`. Use tenant-scoped predicates and deterministic tie breaking. Verify equal timestamps, no missing/duplicate records, invalid and foreign cursor rejection, RBAC, typed client drift and browser traversal. | Agent                                         |
| P1 implementation/production | `packages/integrations/src/email/smtp-email.provider.ts` throws service unavailable on send. No SMTP credential variables exist. Only live SMTP verification was deferred.                                                                                                    | If SMTP stays in scope, define real configuration, safe transport, delivery semantics and failure/reconciliation. Prove receipt on local test SMTP and controlled sandbox without claiming exactly-once delivery. An explicit product decision can instead select Resend as the sole external transport.                                         | Agent, user selects scope or provides sandbox |
| P1 credentialed production   | Resend adapter exists, but a verified sender/key and real recipient delivery remain unverified. SMTP deferral does not cover Resend.                                                                                                                                          | Verify actual invitation, recovery and asynchronous notification delivery to controlled inboxes. Ensure message IDs and retries correlate with delivery records.                                                                                                                                                                                 | User provisions, agent verifies               |
| P1 credentialed production   | External AI, GitHub, Calendar, Stripe sandbox, SMTP delivery and hosted S3 were temporarily deferred. No live credentials or successful provider evidence were found here.                                                                                                    | Run the [provider checklist](../development/phase-28.1-provider-checklist.md) against isolated test resources. Verify metering, scoped consent, webhook signatures, actual reconciliation and signed uploads.                                                                                                                                    | User provisions, agent verifies               |
| P2 known horizons            | No persisted or streaming Copilot conversation contract, no complete external agent action transport; OTLP collector delivery, replicated failover, visual timing and hosted scanner remain unverified.                                                                       | Treat separately when required by release scope. Review `ai/rag.service.ts`, `agents/tools/external-action-tools.ts` and the threat model. Add explicit acceptance for each capability surfaced publicly.                                                                                                                                        | Agent and scope owner                         |

## 10. Test and performance evidence

| Checkpoint             | Observed result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 21               | 104,480 searchable objects, eight clients, baseline p95 2,522.17 and 2,186.63 ms. Latency gate failed.                                                                                                                                                                                                                                                                                                                                                                                          |
| Phase 21.1             | Same workload, deterministic 1,536-dimensional vectors, p95 410.00, 401.88 and 406.30 ms. All 18 gate checks passed.                                                                                                                                                                                                                                                                                                                                                                            |
| Phase 28               | Follow-up p95 694.48, 732.15 and 784.53 ms. 3,600 successful requests. Original cumulative invocation 12/18, with separate targeted recoveries.                                                                                                                                                                                                                                                                                                                                                 |
| Phase 28.1 initial     | Search p95 428.72, 437.48, 361.65 ms.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Phase 28.1 post-fix    | 671.35, 495.76, 524.87 ms p95, zero HTTP errors across 3,600 requests, 24 rank-one probes each run and all 240 tracked events converged per run. 18/18 in one invocation, **190 unit, 7 live integration, 236 E2E**. Empty and populated migration rehearsal passed. Five-role checks produced 30 allowed requests, 64 denied and eight empty protected searches. Broker and worker recovery each processed a single effect.                                                                    |
| Browser and Phase 28.2 | Historical **19 browser workflows** and **35 Figma states at each of two viewports**. The primary connected demo passed. Phase 28.1 added eight live operations stages and three signed-storage/collaboration stages. Phase 28.2 passed **30 distinct targeted unit tests, 12 fixture-backed Playwright workflows** and two live identity/provider-error runs after two single-listener Kafka failures. The successful clean broker used the Compose-style internal/external listener topology. |

Node closed-loop workload, 25 iterations per client per scenario, actual PostgreSQL/Redis/Kafka with local deterministic providers. The Phase 28.1 host recorded Windows 10 build 19045, an Intel i5-8365U with eight logical CPUs, roughly 16 GiB of RAM and Node 24.13.0. The indexed dataset comprised 80 projects, 72,000 tasks, 25,600 comments, 4,800 documents and 2,000 meetings, with 4,800 vectors. Both the original threshold and exact-vector reference were preserved. The Phase 28.1 post-fix mean p95 was 563.99 ms versus 737.05 ms in Phase 28. A small diagnostic identified lexical retrieval as the largest measured branch and had warm PostgreSQL buffers. The earlier slowdown's cause remains unproven. Phase 28.2 changed deployed environment validation and targeted test harnesses. The cumulative benchmark was not rerun on that checkpoint. This handover reports existing evidence. No additional runtime verification was performed.

[Backend report and plans](../development/backend-release-report.md) · [21 baseline](../development/phase-21-benchmark.json) · [21.1 evidence](../development/phase-21.1-benchmark.json) · [28 evidence](../development/phase-28-benchmark.json) · [28.1 evidence](../development/phase-28.1-benchmark.json) · [Connected demo](../development/phase-28-demo.json)

## 11. Configuration inventory

Use root `.env` for local backend and Compose values, based on `.env.example`. Use per-service secret injection or an untracked restricted file on deployed hosts. Never put backend keys in `apps/web`. Only the public origins go into `apps/web/.env.local`, based on its template, or into the Vite build environment. Names and defaults below are from `packages/config/src/env.schema.ts`, Compose and direct runtime reads. “Optional” means the schema permits omission for some modes, even when the feature requires it.

| Exact variables                                                                                                                                     | Purpose, requirements, source and verification                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`, `SERVICE_NAME`, `API_PORT`, `REALTIME_PORT`, `LOG_LEVEL`, `SHUTDOWN_GRACE_MS`                                                           | Runtime environment, service naming, listeners (3000/3001 defaults), log verbosity and stop timeout. Defaults exist. Set the actual hosting mode and verify the probe and graceful stop.                                                                                                                                                                                                                                                                   |
| `CORS_ORIGIN`, `BODY_LIMIT`, `RATE_LIMIT_TTL_MS`, `RATE_LIMIT_MAX`, `SWAGGER_ENABLED`                                                               | Exact web origin allowlist, request limit, rate window and count, API documentation toggle. Production forbids wildcard origins. Check browser preflight, cookie refresh and `/docs-json` in controlled environments.                                                                                                                                                                                                                                      |
| `DATABASE_URL`, `DATABASE_POOL_SIZE`, `TEST_DATABASE_URL`                                                                                           | Backend PostgreSQL URI, optional pool setting, isolated E2E database. Production requires a URL. Build the URI from a private DB role and secret. Verify with Prisma status and API readiness.                                                                                                                                                                                                                                                             |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`                                                                                | Local Compose database initialization and host bind. Choose local credentials, keep URI aligned and verify with `docker compose ps`. Values initialize fresh volumes; changing them later does not rotate a password in an existing cluster.                                                                                                                                                                                                               |
| `REDIS_URL`, `REDIS_PORT`                                                                                                                           | Runtime Redis URI and local Compose port, respectively. Obtain from own deployment or managed Redis. Distributed admission and realtime recovery depend on Redis; verify Redis ping and live subscriptions.                                                                                                                                                                                                                                                |
| `KAFKA_BROKERS`, `KAFKA_CLIENT_ID`, `KAFKA_CONSUMER_GROUP`, `KAFKA_PORT`, `KAFKA_UI_PORT`                                                           | Runtime bootstrap list, client identity and default group, and two Compose port overrides. Use reachable listeners from each process. Check worker startup, event convergence and process recovery. Leave the optional local UI private.                                                                                                                                                                                                                   |
| `JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_ISSUER`, `JWT_AUDIENCE`                                                                                        | Share server-generated signing secret and matching JWT settings between API and realtime. Production requires at least 32 characters. Test sign-in, refresh rotation and revocation.                                                                                                                                                                                                                                                                       |
| `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_KEYRING`, `INTEGRATION_KEY_VERSION`                                                                      | Generate a private 32-byte hex key or use the versioned JSON keyring with matching current version across processes. Retain older keys needed for stored OAuth ciphertext until rotated. Test reconnect and encrypted-token reads.                                                                                                                                                                                                                         |
| `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`, `AI_MODEL_RATES`                                                                                        | Use explicit local LLM for dev or OpenAI at deployment. The schema names other choices but current DI uses local or OpenAI. Do not promise Anthropic, Google or Azure integrations based on enum labels. Obtain a project-scoped OpenAI key and configure model rates, then verify citations, planning and usage. Missing deployed LLM credentials fail generation.                                                                                        |
| `EMBEDDING_PROVIDER`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, `SEARCH_PROVIDER`, `HYBRID_SEARCH_RRF_K`                      | Deterministic fixtures locally. Staging and production require OpenAI selection and key as of 28.2. Match 1,536 dimensions and re-index for model changes. The active provider is PostgreSQL search. Verify rank probes, forbidden results and latency.                                                                                                                                                                                                    |
| `OAUTH_REDIRECT_URIS`, `OAUTH_GITHUB_CLIENT_ID`, `OAUTH_GITHUB_CLIENT_SECRET`, `OAUTH_GITHUB_WEBHOOK_SECRET`                                        | Backend allowlist, GitHub OAuth client credentials and signed ingress. Create a GitHub OAuth application and register exact frontend callback `http://localhost:5173/settings/integrations` locally, or the corresponding HTTPS path. Ingress `/v1/integrations/GITHUB/webhooks`. Missing credentials show a connect error. Verify consent, controlled repo sync, reconnection and ingress.                                                                |
| `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET`, `OAUTH_GOOGLE_WEBHOOK_SECRET`                                                               | Google Cloud OAuth client for Calendar API and channel-token/ingress secret. Same redirect and `OAUTH_REDIRECT_URIS` as GitHub. Ingress `/v1/integrations/GOOGLE_CALENDAR/webhooks`. Use a controlled test account and verify sync and reconnect. Missing credentials show a connect error.                                                                                                                                                                |
| `BILLING_PROVIDER`, `BILLING_PLANS`, `BILLING_RETURN_URL`, `BILLING_GRACE_HOURS`                                                                    | Choose disabled/local/Stripe sandbox, optionally override plan features/quotas, set frontend return, and configure grace period. Local billing only supports dev/test. Local return is `http://localhost:5173/settings/billing`. Verify authorized checkout and webhook-driven effective plan.                                                                                                                                                             |
| `STRIPE_TEST_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRO_PRICE_ID`, `STRIPE_ENTERPRISE_PRICE_ID`                                              | Required together for Stripe sandbox. Obtain sandbox key, two distinct recurring prices, and CLI or test webhook signing secret. Ingress `/v1/billing/webhooks/stripe`. Incomplete startup config and live keys are rejected when Stripe is selected. The current provider guard also excludes production mode; production billing requires a separate design and decision.                                                                                |
| `EMAIL_PROVIDER`, `IDENTITY_EMAIL_API_KEY`, `IDENTITY_EMAIL_FROM`                                                                                   | Direct email provider selector and Resend key/verified sender. Local identity flow can use memory mail. Set `resend` for external worker notification delivery and supply verified sender settings. Local console/memory transport is restricted to dev/test. Check controlled invite, verification, reset and notification delivery. SMTP is a fail-closed adapter with no supported `SMTP_*` configuration.                                              |
| `STORAGE_DRIVER`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `MAX_FILE_SIZE_BYTES` | Share private S3 object storage across API and worker, use scoped credentials issued by the storage provider, and expose the signed endpoint to the browser over trusted HTTPS. Optional custom endpoint for S3-compatible service. Set exact bucket CORS. SDK can use its credential chain when explicit keys are absent. Missing valid access can surface in storage readiness or transfer; memory is process-local. Run the signed transfer smoke test. |
| `MEETING_AI_PROVIDER`, `RECORDING_ORIGINS`, `MALWARE_SCANNER_HOST`, `MALWARE_SCANNER_PORT`                                                          | Managed transcription mode, recording-origin allowlist, and private ClamAV endpoint. Configure OpenAI key and rates for managed PCM WAV. A missing scanner in deployed modes leaves uploads quarantined. Verify extraction/transcript and validated playback using a consented fixture.                                                                                                                                                                    |
| `OTEL_ENABLED`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `JOBS_ENABLED`                                                                                       | Enable optional observability endpoint, and control new job claims. Configure collector and verify delivery. Pausing claims must be coordinated across replicas.                                                                                                                                                                                                                                                                                           |
| `VITE_NEXORA_API_ORIGIN`, `VITE_NEXORA_REALTIME_ORIGIN`                                                                                             | Public API and Socket.IO origins. Build-time input for hosted web. Local defaults in template are `http://localhost:3000` and `http://localhost:3001`. Use consistent hostnames and supported origin syntax.                                                                                                                                                                                                                                               |

Test/benchmark variables are documented in [tests/load/README.md](../../tests/load/README.md) and `scripts/release-verify.mjs`. The consolidated [provider setup checklist](../development/phase-28.1-provider-checklist.md) supplies official account links, exact sandbox commands and missing-provider acceptance. Neither credential absence nor approval to defer a sandbox check proves the hosted flow.

## 12. Local engineering and operations

Run from the repository root. Use Node ≥22.12 because README guidance in two places differs and the actual toolchain is pinned by the lockfile. Activate pnpm 10.34.9. First-time setup on PowerShell:

```powershell
Copy-Item .env.example .env
Copy-Item apps/web/.env.example apps/web/.env.local
# Populate the local backend environment before starting. Keep localhost consistent.
pnpm install --frozen-lockfile
docker compose up -d --wait postgres redis kafka
pnpm exec prisma validate --schema=prisma/schema.prisma
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm build
```

```powershell
# Each process in a separate terminal
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/realtime/dist/main.js
pnpm dev:web
```

Use API `/health/live` and `/health/ready`, realtime `/health/live` and Socket.IO handshake, and worker startup logs. Default ports are 3000 API, 3001 realtime, 5173 web, 5432 PostgreSQL, 6379 Redis, 9092 Kafka and 8080 optional Kafka UI. Kafka internal listener uses 29092. Use `pnpm dev:web:demo` for the isolated visual preview. For actual deterministic DB demo set disposable `RELEASE_DATABASE_URL`, `DATABASE_URL` and `RELEASE_PASSWORD`, migrate and build, then run `pnpm release:seed demo` and `pnpm release:local`. Follow the load runbook for fixture identities and benchmark configuration.

| Operation          | Supported commands and guard                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type, lint, build  | `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm openapi:check`.                                                                                                                                                                                                                                                         |
| Individual/backend | `pnpm test:unit --runInBand`, `pnpm test:integration --runInBand`, `pnpm test:e2e --runInBand`. Supply an isolated test DB and set `RUN_LIVE_INFRA_TESTS=true` for tests that require real dependencies.                                                                                                                                        |
| Browser            | `pnpm test:web`; filter with `pnpm --filter @nexora/web exec playwright test <spec> --workers=1`. Install Playwright browser or set `PLAYWRIGHT_CHANNEL=msedge`. The 28.x mjs live harnesses require a built stack and migrated disposable database named as documented.                                                                        |
| Full lane          | Set four distinct loopback `nexora_release_*` DB URLs using `RELEASE_EMPTY_DATABASE_URL`, `RELEASE_UPGRADE_DATABASE_URL`, `TEST_DATABASE_URL`, `RELEASE_DATABASE_URL`; set a disposable `RELEASE_PASSWORD` of at least 16 characters. Run `pnpm release:verify` once uninterrupted.                                                             |
| Benchmark only     | With a migrated benchmark DB, `pnpm release:seed benchmark`, `pnpm release:benchmark-gate`; targeted `pnpm release:local --benchmark`, `--authorization`, `--cold-search` or `--worker-recovery`. `pnpm release:broker-recovery` uses a separate disposable Docker broker.                                                                      |
| Inspect            | `docker compose ps`, `docker compose logs --tail=100 postgres redis kafka`, `pnpm prisma:migrate:status`. Correlate API/worker/realtime logs with request IDs, outbox IDs and job statuses. Keep provider secrets and signed URLs out of logs.                                                                                                  |
| Recover            | Restore correct Docker listener topology and healthy dependencies before restarting a failed process. Cold isolated single-listener Kafka attempts failed in 28.2; repeated clean startup passed with internal and external listeners. Inspect leases/outbox and DLQs before retrying. Never blindly replay external sends or reset a database. |

## 13. Deployment roadmap

Existing assets are local Compose, a GitHub CI verification workflow, application build/start scripts, security runbooks and isolated verification. The following deployment design is **proposed**. It is not an existing released infrastructure phase.

| Order | Work                                                         | Acceptance                                                                                                                                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A     | Resolve remaining Phase 28.x software and live browser gates | Complete control-level live coverage, reconnect and permission recovery, resolve tracked local contract defects, and retain evidence per case.                                                                                                                                                             |
| B     | Complete local release decision                              | One fresh 18/18 invocation after affected changes, browser/parity checks, zero benchmark HTTP errors, relevance probes and three search p95 values below 1 s. Record current tree/revision and mark local and Phase 29 status explicitly.                                                                  |
| C     | Prepare and verify provider test resources                   | Register local/staging or test URLs as applicable. Execute each provider flow that can run before hosting. Carry only explicitly allowed deferred checks to staging; production requires their evidence and an SMTP scope decision.                                                                        |
| D     | Implement Phase 29 delivery infrastructure                   | Pin application images, adapt health-aware Compose, add isolated staging provisioning, secret injection and CI/CD with environment approval. Verify one installer/rollout path, worker startup, pre-existing data migration and rollback rehearsal.                                                        |
| E     | Provision a single VPS                                       | Start estimating from measured concurrency and separate DB/Kafka/app CPU, memory, disk/fsync and connection budgets. For portfolio evaluation, compare affordable hosts with roughly 4 vCPU and 8–16 GiB before load testing. Re-measure on the chosen host; single-host availability is a known tradeoff. |
| F     | Configure DNS, TLS, data retention and backups               | HTTPS front door, controlled public 80/443, restrict SSH and keep DB/Kafka/Redis/storage admin internal. Configure DNS and exact OAuth/billing URL allowlists. Use private persisted storage, encrypted off-host backups, restore drill and clear retention.                                               |
| G     | Deploy and verify                                            | Ship pinned revision, run safe migrations once, carry out health, session, browser, provider, security, trace and throughput smoke tests. Verify worker lag, queue/disk growth and alarms. Roll back app images only if schema compatible, otherwise use preplanned restore/fix-forward.                   |
| H     | Phase 30 portfolio and final release                         | Finish hosted runbook, seeded demo, architecture, visuals, evidence and known limitations. Public demo must be isolated from personal data and paid-provider abuse. Publish only after explicit launch approval.                                                                                           |

Suggested topology is one TLS reverse proxy serving the static SPA with history fallback and forwarding REST and Socket.IO. Use stable, same-site application/API origins, verified cookie/CORS settings and websocket upgrade support. Run API, worker, realtime, PostgreSQL/pgvector, Redis and Kafka on private container networks. Choose hosted private S3-compatible storage or a properly secured, backed-up private storage service. One VPS cannot demonstrate independent failure domains. Establish off-host backups and tested restores first. Monitor latency, CPU/RAM/disk, storage, connection pools, Kafka lag, job leases, DLQ depth, auth errors and provider spend. [Compose production guidance](https://docs.docker.com/compose/how-tos/production/) · [PostgreSQL 16 backup](https://www.postgresql.org/docs/16/backup-dump.html) · [Caddy HTTPS](https://caddyserver.com/docs/automatic-https)

## 14. Project owner actions

- **Now:** Open this same workspace in Claude Code, or transfer reviewed Phase 28.x files along with the handover. A clone will omit them. Do not share `.env`, credentials, database dumps or raw browser artifacts. The agent can inventory the safe diff and execute local remediation.
- **When provider verification begins:** Create controlled OpenAI, GitHub, Google Cloud, Stripe sandbox, Resend and storage resources using the official links and variable names in the [provider checklist](../development/phase-28.1-provider-checklist.md). Put values in root `.env` for local tests or in a deployment secret store. The agent can implement and execute validation once credentials are present, while account consent and test payment action may require you.
- **Before infrastructure purchase:** Choose domain and VPS budget and authorize payment/account access. Configure DNS from your registrar after the deployment provides the actual IP. The agent can write infrastructure and test HTTPS and health after access is granted.
- **Before public release:** Decide whether SMTP remains a capability or Resend is the sole external transport. Approve the public demo account and portfolio content. Confirm ownership and consent for any recordings used. The agent can seed synthetic data, verify the finish criteria, and prepare release artifacts.

## 15. Instructions for Claude Code

1. Read `AGENTS.md`, `CURRENT_STATE.md`, the current release matrix and the actual changed files. Verify HEAD and working tree before using this snapshot. Do not switch branches, reset, overwrite user changes or assume the remote includes the work.
2. **First task:** implement backward-compatible tenant-scoped audit-history pagination and add a live browser test that traverses more than one page. Inspect `apps/api/src/modules/audit/{audit.controller,audit.service}.ts`, `apps/web/src/{client/admin-api.ts,features/Admin.tsx}` and the versioned OpenAPI contract before editing. Keep legacy behavior and permission checks, then exercise cursor ordering, cross-tenant inaccessibility, UI reload and API drift.
3. Next deliver targeted live reconnect and coverage-gap tests. Batch affected verification before a fresh gate; avoid repeating the original full audit. Keep actual results, unexecuted gates and exceptions visible in the report.
4. Preserve tenant guards, relationship-aware authorization, idempotency and DB atomicity, approvals and AI budgets. Do not bypass release thresholds, retries/DLQ, access checks or external provider signing. Do not auto-retry ambiguous external side effects or enable live billing.
5. Preserve Figma source and interface. Follow existing app wiring and scoped cache patterns. Do not wholesale replace the backend, split the monorepo, introduce another broker, or remake the UI for defect fixes.
6. Keep deployment and portfolio implementation in their explicitly authorized phases. Use this map for orientation, then inspect the exact domain and test rather than scanning every package again.
