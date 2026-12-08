# Phase 17 development record

## Delivered

- Persisted-outbox validation and idempotent intake across task, project, comment, meeting, document, integration and plan application events.
- Revision-based project recomputation using existing jobs, hourly sweeps, and the Phase 10 risk scorer. Current records produce confirmed state signals. Text reports and meeting extractions produce inferred observations.
- Deterministic downstream paths, milestone references and schedule estimates where dates and effort support them. Unknown estimates retain reachability and evidence.
- Explainable duplicate suggestions for tasks, applied-plan requirements and meeting action items. Stable insight records retain confirmation, acknowledgement, dismissal, resolution and audit feedback.
- Project-filtered notifications and approval-controlled task changes using the existing tool registry, policy and task update path.

## Demonstration

Create a private launch project with a blocking chain from Authentication to Deploy public beta to Publish release notes. Add a project comment stating that Authentication is delayed while the team waits for sign-off. The worker consumes the stored comment event and queues project recomputation. The project intelligence endpoint then shows the comment as inferred delay evidence, the two downstream tasks and the critical path. Since the comment gives no duration, the delay estimate stays unknown. No task version changes until a human approves and executes a proposed mitigation.

A later edit saying Authentication is ready removes the active risk after recomputation. A duplicate-work dismissal survives subsequent runs. Project members can inspect their project, while a tenant member without the project grant cannot read the data or infer it from unread notification counts.

## Database and contracts

`20261207000000_phase17_workspace_intelligence` adds project revision state, signals, findings and review statuses. Composite foreign keys bind the new records and scoped notifications to the same tenant and project. Existing agent runs default to existing visibility. Intelligence mitigation runs and approvals use project-restricted visibility.

`WORKSPACE_INTELLIGENCE` uses the existing durable queue. Comment updates/deletes and task dependency/archive mutations now produce canonical outbox events. Project-only approval notifications use `agent.approval.project_requested`, which remains outside tenant-wide approval automation. See the [intelligence API](../api/README.md#workspace-intelligence) for REST operations.

## Limits and security

- The scheduler only consumes events backed by a persisted outbox record. Integration signals require explicit project binding, and the binding applies to future events.
- Evidence matching from text is deterministic and conservative. A project-level comment attaches to a task when it names one unambiguous task. This phase does not use a paid LLM for extraction.
- Job analysis is bounded to the first 1,000 active tasks and 5,000 blocking or related dependency rows. Duplicate scoring samples up to 64 records and returns up to 40 suggestions. Cross-project duplicate suggestions are outside the scope of this implementation. Schedule impact assumes finish-to-start dependencies and elapsed hours.
- Paid embeddings run only on an hourly sweep with the existing AI budget check and usage ledger. Lexical results remain available for event-driven computations without matching cached embeddings. Vendor calls and large-workspace load testing were unexecuted.
- Project insight alerts are in-app only. For the project owner, a finding is throttled to one alert per 24 hours, with at most three alerts from one recomputation. Project-scoped rows are filtered from unread counts after revocation and excluded from outbound email digests.

## Reproduction

Use a disposable local database and the repository setup. Set `DATABASE_URL` for migration deployment and `TEST_DATABASE_URL` to the same isolated database for Jest. Set `RUN_LIVE_INFRA_TESTS=true` for the infrastructure suite.

```sh
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm lint
pnpm -r --workspace-concurrency=1 --if-present build
pnpm -r --workspace-concurrency=1 --if-present typecheck
pnpm test:unit --runInBand
pnpm test:integration --runInBand
pnpm test:e2e --runInBand
```

## Verification

| Check                                                    | Result                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Prisma validation, client generation, deploy and status  | Passed. All 11 migrations applied to the isolated PostgreSQL database. |
| ESLint, build and typecheck                              | Passed. Build and typecheck used workspace concurrency 1.              |
| Unit                                                     | 173 passed across 25 suites                                            |
| Live PostgreSQL, Redis and Kafka integration             | 5 passed across 2 suites                                               |
| End-to-end                                               | 211 passed across 17 suites                                            |
| External GitHub, Calendar and paid embedding calls, load | Unexecuted                                                             |

Earlier checks exposed an optional-field approval hash mismatch, lint regressions, and an interruption while Docker was stopped. Those checks were rerun after the fixes and service recovery. The final E2E run verifies that a confirmed deadline change uses the previous due date as the estimate baseline.

## Files

### Added

- `apps/api/src/modules/workspace-intelligence/{duplicates.service,impact,recompute.service,workspace-intelligence.controller,workspace-intelligence.module,workspace-intelligence.service}.ts`
- `apps/api/src/modules/agents/run-visibility.ts` and `apps/api/src/modules/notifications/notification-visibility.ts`
- `apps/worker/src/consumers/workspace-intelligence.consumer.ts` and `packages/contracts/src/workspace-intelligence.contracts.ts`
- `prisma/migrations/20261207000000_phase17_workspace_intelligence/migration.sql`
- `tests/unit/workspace-impact.spec.ts`, `tests/e2e/workspace-intelligence.e2e-spec.ts` and this phase record

### Updated

- `apps/api/src/modules/agents/{agent-executor.service,agents.controller,agents.module,approval.service}.ts` and `tools/task-tools.ts` in that module
- `apps/api/src/modules/ai/project-risk.service.ts`, `comments/comments.service.ts`, `jobs/{jobs.module,jobs.service}.ts` and `tasks/tasks.service.ts` under the API modules directory
- `apps/api/src/modules/notifications/{notifications.dto,notifications.service}.ts` and `digests/digest.service.ts` in that module
- `apps/worker/src/{worker.module,services/scheduled-jobs.service}.ts`
- `packages/contracts/src/index.ts`, `packages/database/src/background-jobs.service.ts` and `prisma/schema.prisma`
- `tests/unit/{agent-approval-policy,agent-planner-idempotency,agent-policy-engine}.spec.ts`
- `.env.example`, `README.md`, `docs/api/README.md` and `docs/architecture/system-overview.md`
