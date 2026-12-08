# Phase 14 development record

The [engineering audit](phase-14-audit.md) contains feature status, evidence and remaining work. The [development setup](../../README.md) includes service startup, test database provisioning and verification commands. This phase preserves the three existing applications and adds no dependencies.

## Changes delivered

- Reconciled deployment history with the existing schema and added a read-only cross-tenant relationship check.
- Serialized conflicting dependency, project membership and tenant owner mutations. Scoped project activity, search, meeting access, webhook routing and recipient relationships.
- Rechecked active permissions on WebSocket delivery and agent execution. Strengthened action claims, approval consumption and grant revocation.
- Made outbox retries observable and database projection effects transactional. Corrected JSONB payload encoding and restored the approval-request event consumed by automation.
- Isolated E2E database selection, updated provider configuration, and documented actual external-provider limitations.

## Reproduction

Run the commands from the repository root with a disposable database. For PowerShell, export `TEST_DATABASE_URL` first, then set `$env:DATABASE_URL = $env:TEST_DATABASE_URL`. Prisma CLI and E2E must point to the same migrated test database. Run live integration with `RUN_LIVE_INFRA_TESTS=true`. For the default E2E suite unset this flag. Kafka transport is independently exercised by the live integration check.

```sh
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm prisma:migrate:status
pnpm lint
pnpm typecheck
pnpm build
pnpm test:unit --runInBand
pnpm test:integration --runInBand
pnpm test:e2e --runInBand
```

Run `psql -v ON_ERROR_STOP=1 -f docs/development/phase-14-relationships.sql` against the same database. Use `pnpm exec prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code` to inspect the SQL-managed index difference.

## Verification ledger

Local tool versions were Node 24.13.0, pnpm 10.34.9 and Prisma 6.19.3. PostgreSQL used the repository's pgvector image.

| Check                                                                          | Result                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Prisma validate and generate                                                   | Passed                                                                      |
| Clean migration and forward deployment                                         | Passed; 7 historic migrations followed by the Phase 14 migration            |
| Migration status                                                               | Passed, eight migrations applied and none pending                           |
| Index catalog                                                                  | Passed, 125 B-tree, 6 GIN and 1 HNSW indexes in the audit database          |
| Compiled API OpenAPI smoke                                                     | Passed, OpenAPI 3.0.0 with 73 paths served by the built entry point         |
| Workspace typecheck and build                                                  | Passed, all 15 packages and applications                                    |
| Prisma model/catalog diff                                                      | Nonempty; reports only the historic SQL-managed HNSW index                  |
| Read-only tenant relationship audit                                            | Passed; 21 FKs and 3 additional relationships, zero inconsistent references |
| ESLint                                                                         | Passed                                                                      |
| End-to-end                                                                     | Passed, 194 tests in 14 suites                                              |
| Unit                                                                           | Passed; 166 tests in 22 suites                                              |
| Integration                                                                    | Passed; 5 tests in 2 suites with live infrastructure enabled                |
| External provider calls, production-data audit, OS-level crash injection, load | Unexecuted                                                                  |

## File inventory

The root AGENTS.md was created in the preceding instruction-preservation task. Its contents were retained.

### Created

- `docs/development/phase-14.md`
- `docs/development/phase-14-audit.md`
- `docs/development/phase-14-relationships.sql`
- `prisma/migrations/20261206000000_phase14_reconcile_backend/migration.sql`
- `tests/e2e-env.ts`

### Modified

- `.env.example`
- `README.md`
- `apps/api/src/app.setup.ts`
- `apps/api/src/modules/README.md`
- `apps/api/src/modules/activity/activity.controller.ts`
- `apps/api/src/modules/activity/activity.dto.ts`
- `apps/api/src/modules/activity/activity.service.ts`
- `apps/api/src/modules/agents/agent-executor.service.ts`
- `apps/api/src/modules/agents/approval.service.ts`
- `apps/api/src/modules/agents/policy.engine.ts`
- `apps/api/src/modules/agents/tools/external-action-tools.ts`
- `apps/api/src/modules/agents/tools/task-tools.ts`
- `apps/api/src/modules/agents/tools/workspace-search.tool.ts`
- `apps/api/src/modules/ai/ai-usage.service.ts`
- `apps/api/src/modules/ai/context.service.ts`
- `apps/api/src/modules/ai/rag.service.ts`
- `apps/api/src/modules/comments/comments.service.ts`
- `apps/api/src/modules/integrations/integrations.service.ts`
- `apps/api/src/modules/meetings/meetings.module.ts`
- `apps/api/src/modules/meetings/meetings.service.ts`
- `apps/api/src/modules/memberships/memberships.service.ts`
- `apps/api/src/modules/notifications/notifications.controller.ts`
- `apps/api/src/modules/notifications/notifications.module.ts`
- `apps/api/src/modules/notifications/notifications.service.ts`
- `apps/api/src/modules/projects/projects.service.ts`
- `apps/api/src/modules/search/search.service.ts`
- `apps/api/src/modules/tasks/tasks.service.ts`
- `apps/realtime/src/realtime-auth.service.ts`
- `apps/realtime/src/realtime.gateway.ts`
- `apps/worker/src/consumers/activity-events.consumer.ts`
- `apps/worker/src/consumers/document-events.consumer.ts`
- `apps/worker/src/consumers/meeting-events.consumer.ts`
- `apps/worker/src/consumers/notification-events.consumer.ts`
- `apps/worker/src/consumers/project-events.consumer.ts`
- `apps/worker/src/consumers/task-events.consumer.ts`
- `docs/api/README.md`
- `docs/architecture/repository-structure.md`
- `docs/architecture/system-overview.md`
- `docs/runbooks/database-migrations.md`
- `package.json`
- `packages/config/src/config.module.ts`
- `packages/config/src/env.schema.ts`
- `packages/events/src/dead-letter.service.ts`
- `packages/events/src/idempotency.service.ts`
- `packages/events/src/kafka-event-bus.ts`
- `packages/events/src/outbox-relay.service.ts`
- `packages/integrations/src/email/email-provider.registry.ts`
- `packages/integrations/src/email/smtp-email.provider.ts`
- `packages/integrations/src/providers/calendar/calendar-integration.provider.ts`
- `packages/integrations/src/providers/github/github-integration.provider.ts`
- `packages/intelligence/src/extraction/deterministic-intelligence.provider.ts`
- `packages/intelligence/src/extraction/openai-intelligence.provider.ts`
- `packages/intelligence/src/intelligence.module.ts`
- `packages/intelligence/src/providers/openai-llm.provider.ts`
- `packages/intelligence/src/transcription/deterministic-transcription.provider.ts`
- `packages/intelligence/src/transcription/whisper-transcription.provider.ts`
- `packages/search/src/embedding/deterministic-embedding.provider.ts`
- `packages/search/src/providers/postgres-search.provider.ts`
- `tests/e2e/agent-approvals-security.e2e-spec.ts`
- `tests/e2e/agents-execution.e2e-spec.ts`
- `tests/e2e/async-events-worker.e2e-spec.ts`
- `tests/e2e/comments-activities.e2e-spec.ts`
- `tests/e2e/integrations.e2e-spec.ts`
- `tests/e2e/projects-tasks.e2e-spec.ts`
- `tests/e2e/realtime-websockets.e2e-spec.ts`
- `tests/integration/infrastructure.spec.ts`
- `tests/jest.base.ts`
- `tests/jest.e2e.config.ts`
- `tests/unit/agent-approval-policy.spec.ts`
- `tests/unit/agent-policy-engine.spec.ts`
- `tests/unit/notifications-automation-email.spec.ts`
