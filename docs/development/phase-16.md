# Phase 16 development record

## Delivered

- Plain-text and indexed-document submission with durable generation and explicit failure states.
- Structured requirements, ambiguities, assumptions, constraints, deliverables, acceptance criteria, milestones, tasks and subtask hierarchy.
- Schema and source-reference validation, up to two correction calls after the initial attempt, cycle checks, topological order, critical path and impossible-deadline detection.
- Evidence-based owner recommendations, hybrid-search duplicate candidates, immutable edit and regeneration versions, comparison and mutation previews.
- Approval bound to the content version, evidence and mutation preview. The application transaction reuses the domain services and agent policy, writes audit history and returns the existing result on replay.

## Database and contracts

`20261206020000_phase16_project_planning` adds two tables and the draft status enum. The version foreign key includes both tenant ID and plan ID. `PROJECT_PLAN_GENERATE` uses the existing durable job store. `project_plan.applied` uses the outbox with the plan version as causation and includes the project and created task IDs. See [REST operations](../api/README.md#project-planning) for routes and request shapes.

## Security and limits

The requester and approver must retain tenant authorization and access to the selected source projects. The approval expires after one hour and incorporates source revisions. Retrieved text is passed as JSON data under a fixed system instruction. The generator has no tool invocation interface. Only the explicit apply route can write a project or task. Provider calls use the existing usage ledger and budget checks. An interrupted call may already have incurred provider cost and is treated as uncertain rather than replayed.

Milestones materialize as zero-effort summary tasks. Owner recommendations use submitted skill and capacity evidence together with current outstanding estimated assignments. They are advisory, and new tasks are created unassigned. The deadline check uses the longest finish-to-start dependency chain as a lower bound and assumes continuous elapsed hours. It does not forecast working calendars or team availability. Document input is bounded to eight selected documents and a limited number of indexed chunks per document. Hybrid-search checks are advisory and are refreshed on read. External LLM calls and large-tenant load were unexecuted.

## Reproduce

Run against a migrated disposable database. Set `TEST_DATABASE_URL` for Jest and point `DATABASE_URL` at the same database for migration deployment. For live infrastructure integration, set `RUN_LIVE_INFRA_TESTS=true`.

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

For a live planning run, select the existing OpenAI provider and configure its key and model rates. The launch fixture supplies a deterministic response and needs no external credentials.

## Verification

| Check                                                  | Result                                                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Prisma validation, generation and migration deployment | Passed. The isolated PostgreSQL database applied migration 10.                                                          |
| ESLint and workspace build                             | Passed                                                                                                                  |
| Workspace typecheck                                    | Passed with `pnpm -r --workspace-concurrency=1 --if-present typecheck`. The earlier parallel run exhausted host memory. |
| Unit                                                   | 171 passed across 24 suites                                                                                             |
| Integration                                            | 5 passed across 2 suites with live PostgreSQL, Redis and Kafka                                                          |
| E2E                                                    | 208 passed across 16 suites                                                                                             |
| External LLM calls and load testing                    | Unexecuted                                                                                                              |

The launch suite covered malformed-output correction, preview without writes, source and tenant authorization, regeneration, revoked membership, edited approvals, concurrent idempotent application, persisted milestones and subtasks, and usage of the existing project and task event paths.

## Files

### Added

- `apps/api/src/modules/planning/{plan-analysis,plan-generation.service,planning-source.service,planning.controller,planning.module,planning.service}.ts`
- `packages/contracts/src/project-planning.contracts.ts`
- `prisma/migrations/20261206020000_phase16_project_planning/migration.sql`
- `tests/unit/plan-analysis.spec.ts`, `tests/e2e/project-planning.e2e-spec.ts` and this phase record

### Updated

- `apps/api/src/modules/{agents/approval.service,agents/policy.engine,audit/audit.service,jobs/jobs.module,jobs/jobs.service,projects/project-authorization.service,projects/projects.service,tasks/tasks.service}.ts`
- `packages/contracts/src/index.ts`, `packages/database/src/background-jobs.service.ts`, `packages/intelligence/src/providers/openai-llm.provider.ts` and `prisma/schema.prisma`
- `.env.example`, `README.md`, `docs/api/README.md` and `docs/architecture/system-overview.md`
