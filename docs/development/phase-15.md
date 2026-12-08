# Phase 15 development record

The [operations runbook](../runbooks/background-jobs.md) documents scheduler placement, the job lifecycle, limits and recovery. The [API guide](../api/README.md) describes owner/admin job controls, deferred agent starts and notification timezones.

## Delivered

- PostgreSQL job state with distributed scheduling, atomic claims, per-tenant fairness, execution leases, cancellation, bounded retry and dead-letter routing.
- Deadline reminders, overdue detection, blocked escalation, timezone-aware digests, weekly health, integration sync, approval expiry and search vector repair.
- Deferred agent starts and approval continuations using the existing policy and budget checks. The planning checkpoint is replayable before a tool-effect attempt. Uncertain effects require reconciliation.

## Database and contracts

`20261206010000_phase15_durable_jobs` adds the job table and supporting indexes, three notification types, a UTC-default timezone and an in-app visibility flag. Existing notification records stay visible. Job failures publish a sanitized `job.failed` envelope using the existing outbox. Scheduled email delivery uses a one-attempt claim and carries the originating job ID.

## Security and limitations

Job APIs use tenant OWNER/ADMIN authorization and omit worker payloads and lease credentials. Scheduled recipients must be active and have project access when the notification is composed. Agent jobs revalidate the requester. Integration and agent effects that may have started are ineligible for automatic replay. An active provider call can finish after lease expiry. External providers and load were unexecuted.

## Reproduce

Use the README setup and a disposable database. The crash E2E test launches the built job store in a separate process.

```sh
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm lint
pnpm build
pnpm typecheck
pnpm test:unit --runInBand
pnpm test:integration --runInBand
pnpm test:e2e --runInBand
```

Set `RUN_LIVE_INFRA_TESTS=true` for live integration. Use the same isolated database in `TEST_DATABASE_URL` for Jest and `DATABASE_URL` for migrations.

## Verification

| Check                                                | Result                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Prisma validation and client generation              | Passed                                                                                |
| Migration deploy and status on the isolated database | Passed, all nine migrations applied                                                   |
| Prisma catalog comparison                            | Exit 1 for the pre-existing SQL-managed pgvector HNSW index, which Phase 15 preserves |
| Workspace lint, build and typecheck                  | Passed                                                                                |
| Unit                                                 | Passed, 168 tests across 23 suites                                                    |
| Live integration                                     | Passed, 5 tests across 2 suites with PostgreSQL, Redis and Kafka                      |
| End-to-end                                           | Passed, 204 tests across 15 suites                                                    |
| External vendor calls and load testing               | Unexecuted                                                                            |

The job E2E suite exercises duplicate enqueues, worker contention, per-tenant concurrency, process exit after a durable claim, expired lease recovery, stale-token rejection, cancellation, retry exhaustion, uncertain effects, cross-tenant monitoring, agent approval continuation, deadline deduplication and weekly email-only delivery. Unit tests exercise daylight-saving and local-date boundaries.

## Files

### Added

- `apps/api/src/modules/jobs/{calendar,jobs.controller,jobs.module,jobs.service,scheduled-notifications.service}.ts`
- `apps/worker/src/services/scheduled-jobs.service.ts`
- `packages/database/src/background-jobs.service.ts` and `packages/events/src/background-job-runner.ts`
- `prisma/migrations/20261206010000_phase15_durable_jobs/migration.sql`
- `tests/e2e/background-jobs.e2e-spec.ts` and `tests/unit/job-calendar.spec.ts`
- `docs/development/phase-15.md` and `docs/runbooks/background-jobs.md`

### Updated

- `apps/api/src/app.module.ts` and `apps/worker/src/worker.module.ts`
- `apps/api/src/modules/agents/{agents.controller,agents.dto,agent-executor.service,approval.service}.ts`
- `apps/api/src/modules/integrations/integrations.service.ts`
- `apps/api/src/modules/notifications/{notifications.dto,notifications.module,notifications.service}.ts` and `digests/digest.service.ts` in that module
- `apps/worker/src/consumers/notification-events.consumer.ts`
- `packages/contracts/src/{agent,event,notification}.contracts.ts`
- `packages/database/src/{database.module,index}.ts`, `packages/events/src/index.ts` and `prisma/schema.prisma`
- `tests/e2e/agents-execution.e2e-spec.ts` and `tests/unit/notifications-automation-email.spec.ts`
- `.env.example`, `README.md`, `docs/api/README.md` and `docs/architecture/system-overview.md`
