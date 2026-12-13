# System overview

The modular NestJS API serves versioned REST routes, validates DTOs and derives actor and tenant contexts from JWTs and active memberships. Modules share Prisma and PostgreSQL. Search combines text retrieval with pgvector. RAG, risk analysis, planning, tool policy and approval handling run in the API.

Staging and production validate the OpenAI embedding selection and credential before startup. Local development and tests can use deterministic embeddings. Use a fresh test embedding index when changing provider or model because vectors from different models are incompatible.

Document and meeting processing, integration activity and notification dispatch run in the worker. Domain writes can enqueue JSONB outbox records in the business transaction. The relay publishes persisted IDs to aggregate-specific Kafka topics. Consumer groups handle retries and dead letters. Task, project and feed database projections can commit their effect with their unique processed-event marker. External side effects require separate recovery semantics.

The realtime process authenticates Socket.IO clients and uses Redis for presence and room publications. The gateway checks the current session before protected delivery to local sockets. Structured logging and OpenTelemetry are shared across processes. The [Phase 14 audit](../development/phase-14-audit.md) documents limitations, including delivery guarantees and provider availability.

## Scheduled work

PostgreSQL stores scheduled jobs and execution leases. The worker seeds recurring jobs and executes approval and search maintenance. API replicas claim deadline, digest, integration and agent jobs through the same admission transaction. Domain notifications and terminal job events use the transactional outbox. Redis continues to serve presence and realtime delivery. See the [job operations runbook](../runbooks/background-jobs.md).

## Project planning

The planning module stores the brief and immutable content versions under tenant-scoped foreign keys. The Phase 15 API job runner collects authorized document chunks and optionally project-scoped context. The LLM returns data that is validated for schema, source references and DAG consistency. Its output carries no tool authority. Planning uses the existing search and authorization systems to show possible duplicate work and validate proposed writes.

Application locks the plan row, checks the exact version approval and revalidates the requester, approver and source revisions. It uses the existing domain writers for the project, milestone summary tasks, tasks and dependencies inside one transaction. Audit entries, the application result and event outbox rows commit with the mutations.

## Proactive workspace intelligence

A dedicated consumer validates Kafka messages against persisted outbox envelopes. It resolves canonical project ownership and transactionally marks the event processed, advances the project revision and debounces the next job. The Phase 15 runner computes a bounded snapshot. A held revision lock prevents an outdated computation from publishing after newer input. Hourly sweeps catch time-driven findings such as overdue work.

The Phase 10 risk service incorporates evidence-derived observations into its existing score. The dependency engine remains the source of reachability and ordering. Duplicate detection combines the existing project-filtered hybrid search, lexical overlap, eligible embeddings and assignment metadata. Findings use stable IDs and retain reviewer decisions. Project-scoped notifications use the existing preferences with an in-app cooldown.

## Workspace billing

The billing module stores one provider account and its current subscription snapshot per tenant. Provider checkout and portal sessions require current tenant management permissions. The signed Stripe receiver deduplicates deliveries and enqueues reconciliation in one PostgreSQL transaction. Reconciliation reads the provider's current subscription and commits the snapshot, receipt, audit and notifications behind the job lease. The worker schedules an hourly reconciliation for provisioned Stripe customers.

Entitlements and role permissions are independent. Quota-increasing writes acquire a transaction-scoped tenant advisory lock, then count authoritative rows and apply the write. Paid AI operations reserve tokens and estimated cost under the same lock. Successful results settle into the existing AI ledger and budget. Uncertain calls retain their reservations for the relevant usage windows. Billing updates are published on `billing-events` through the outbox.

## Session security and governance

The API and realtime service verify an access JWT against a current persistent session. Refresh rotation consumes a stored digest and atomically replaces it. Replay revokes the family. Browser refresh uses an HttpOnly, host-only, same-site cookie and an exact Origin check. Other protected routes use bearer authorization. Production-style request admission shares rate counters through Redis.

Tenant-aware composite foreign keys protect critical parent relationships. Project resource authorization and private object-store keys remain part of the application boundary. Object downloads require a processed, scanned document. Workers perform byte-count and type checks before accepting a ClamAV result. Governance queries and work use current tenant ownership and durable job leases. See the [trust boundaries and residual risks](threat-model.md).

## Dashboard read models and client contracts

The API produces tenant, project and personal snapshots directly from authorized PostgreSQL records. Project detail, cursor checks and pages use repeatable-read transactions where the response joins multiple projections. Tenant and personal snapshot sections can observe separate commits. Grouped task queries avoid per-project counts. Assignee paging and latest-risk lookup use tenant-leading indexes. Preview sizes are bounded and response caching is disabled to avoid sharing aggregates across actors.

The OpenAPI document combines Nest route and validation metadata with schemas generated from the controller wire types. The browser client package is built from that document and uses only browser APIs. Socket.IO emits authorized, versioned invalidation hints. REST remains the source of record on reconnect or Redis gaps. See the [API integration guide](../frontend/api-integration-guide.md).

## Backend release validation

The release harness starts separate API, worker and realtime processes against an isolated database. It loads deterministic workspace data and measures API latency, database activity and durable outbox progress over the existing services. Agent reads and approvals use the current project membership when a run is associated with a project. The worker suppresses workspace-wide notification automation for project-linked approvals. The [release report](../development/backend-release-report.md) records measured limits and the decision for frontend integration.

Hybrid search scopes vector candidates before limiting them and parses the query vector once per PostgreSQL statement. Partial pg_trgm GIN indexes accelerate the lexical substring path on live tasks and comments. See the [release report](../development/backend-release-report.md) for the execution plans and benchmark conditions.

## Knowledge workspace browser flows

The browser reserves document and meeting audio uploads through the API, sends bytes directly to private object storage, and confirms the completed transfer. The API and worker share object storage. The transactional outbox delivers processing events to Kafka. The worker validates the file and persists status and derived records. Meeting event identity prevents an earlier worker result from overwriting a newer recording. Authorized reads issue short-lived playback or download URLs.

The workspace uses the existing hybrid search provider, with source permissions applied before response construction. The browser pages the server's ranked window and reads only authorized result metadata. Comment replies are scoped to their parent tenant and entity by a database relationship. Redis carries comment, reaction, activity and presence hints to Socket.IO, while the browser rehydrates authorized REST snapshots after reconnection. Presence remains ephemeral and does not broadcast project or task identifiers.

## Phase 26 AI browser flows

Copilot uses the tenant-authorized RAG pipeline and keeps bounded follow-up context in the browser. The Command Center reads persisted runs and actions and sends approval decisions to the existing policy and job orchestration boundaries. Project intelligence uses the workspace intelligence snapshot and the existing project risk and planning services. Foreground polling reconciles long-running operations with their stored state.

### Workspace administration browser integration

The typed API client keeps authority in tenant-scoped controllers. OAuth callbacks consume a one-time attempt bound to the active user and workspace and exchange the code on the API. Billing redirects use server-provided sandbox sessions and verified webhook reconciliation. Notification and administrative queries share the user-and-workspace cache boundary. Governance export cursors are consumed separately for each collection.

Kafka topic provisioning and consumer connection startup retry transient metadata and transport errors with bounded backoff. Consumer startup closes partial connections before retrying. The full-stack smoke harness waits for worker initialization before producing workflow events.
