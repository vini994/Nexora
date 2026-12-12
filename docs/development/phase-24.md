# Phase 24 — Projects, tasks, dependencies and planning

## Implementation

- The imported project list and settings drawer use live project create, update, archive, restore and cursor queries. The live project list exposes lifecycle filters and sorting. Project settings manage authorized project memberships and their roles. Project detail shows backend completion, risk scores and milestones.
- The board and table use paged task reads and server filters. Versioned updates persist task fields, assignment, deadline and Kanban status. The drawer supports subtasks, task archive, comments with mentions and task activity. The board rolls back rejected moves and refreshes the version on conflicts.
- The dependency graph uses independently paged server nodes and edges. The impact drawer uses the backend's directional relationships, counts, order and schedule estimates. It displays stale or unavailable estimates explicitly. The backend validates dependencies and detects cycles. Dependency deletion uses the server's original source task ID.
- Product briefs can use text and authorized ready documents. The plan route shows queued, failed, ready and applied states. The review shows the backend mutation preview and critical path, validates structured edits, approves an exact version, and requires a separate Apply action. Approval expiry and stale versions are enforced by the API.
- Existing authenticated Socket.IO invalidation and scoped caches remain in use. Foreground project, board, graph, member and detail queries revalidate on a 15-second fallback for changes without realtime hints. The plan view polls status. Live mode uses the typed API. The explicit development-only design preview still supports the reference walkthrough.

The frontend changes are in `apps/web/src/client/`, `apps/web/src/features/{Projects,ProjectTools,Planning,Dashboard}.tsx`, the router and shared view types/query hooks. Browser coverage was added at `apps/web/tests/phase-24.spec.ts`.

## Backend and contract changes

- Task creation accepts optional `isMilestone` through the existing task authorization and persistence path. Task update accepts `dueDate: null` to clear the deadline. OpenAPI now accurately describes nullable assignee UUIDs.
- The activity list accepts an optional project UUID for a project timeline that can include related task, document and meeting events. The filter is applied alongside the existing tenant and project authorization predicates before pagination.
- Updated the generated OpenAPI schemas and browser operations. Zero migrations and zero realtime protocol changes. The existing database E2E suite gained milestone, deadline and project-activity coverage.

## Boundaries

Project-level target dates and custom icon/color fields have no persistence contract. The live project form uses supported fields. Project list cards show metrics when present in the authorized summary page. Project detail uses the exact project overview. The milestone section displays the backend's bounded preview.

Plans are reopened by their stable detail URL. There is no workspace plans collection endpoint. Critical-path estimates depend on the backend's available task durations and authorized analysis. The request-level role hints and client validation improve the UI, while API guards enforce membership, project access and plan approval.

## Run and verify

From the repository root, configure the frontend API and realtime origins and start the backend. Launch live mode with `pnpm dev:web`.

```powershell
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
pnpm test:web --grep-invert "Figma screenshot parity"
pnpm test:unit --runInBand --runTestsByPath tests/unit/dependency-graph.spec.ts tests/unit/plan-analysis.spec.ts tests/unit/api-client.spec.ts
```

With Docker Compose PostgreSQL, Redis and Kafka running, set `DATABASE_URL` and `TEST_DATABASE_URL` to the same dedicated test database. Set `REDIS_URL` and `KAFKA_BROKERS` to the local services.

```powershell
docker compose ps
pnpm prisma:migrate:deploy
pnpm test:unit --runInBand
$env:RUN_LIVE_INFRA_TESTS = 'true'
pnpm test:integration --runInBand
pnpm test:e2e --runInBand --runTestsByPath tests/e2e/projects-tasks.e2e-spec.ts tests/e2e/project-planning.e2e-spec.ts tests/e2e/dashboards-contracts.e2e-spec.ts tests/e2e/realtime-websockets.e2e-spec.ts
```

## Results

| Check                                         | Result                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, typecheck, build and OpenAPI drift      | Passed. The final web lint and typecheck rerun passed. Production fixture marker check passed. Vite reported its main-chunk warning at about 1.04 MB minified (259 KB gzip).                                                                                                                                          |
| Cumulative browser workflows                  | Passed 8 tests covering the existing demo and account workflows plus live project creation, milestone creation, Kanban conflict rollback and reload persistence, dependency impact/removal, and versioned plan review and application. Browser live mode used intercepted API responses.                              |
| Focused Phase 24 browser rerun                | Passed 2 tests after adding project edit, archive and restore coverage.                                                                                                                                                                                                                                               |
| Docker and Prisma migration deployment        | Passed. PostgreSQL, Redis and Kafka were healthy. All 15 existing migrations applied to a fresh, dedicated local test database.                                                                                                                                                                                       |
| Unit tests                                    | Passed 184 tests across 28 suites, including dependency graph, plan analysis and the API client.                                                                                                                                                                                                                      |
| Live infrastructure integration               | Passed 7 tests across 3 suites, including PostgreSQL, Redis, Kafka, outbox recovery and retry/DLQ behavior.                                                                                                                                                                                                           |
| Targeted database-backed API and realtime E2E | Passed 23 tests across 4 suites. Coverage included project/task authorization and tenant isolation, task version races, concurrent dependency cycle prevention, dashboard contracts, approval invalidation and apply-once behavior, and authorized Socket.IO delivery. Planning used the deterministic test provider. |
| Live two-browser smoke                        | Passed using two independently signed-in Edge contexts with the local API, Socket.IO, PostgreSQL and Redis. Project creation, task creation and a Kanban move persisted. The second browser received `task.created` and `task.updated` and updated within eight seconds. The move survived reload.                    |
| Screenshot comparisons and full backend E2E   | Unexecuted in the Docker rerun. The eight browser regression tests and four targeted backend E2E suites passed.                                                                                                                                                                                                       |

## Verdict

**READY for Phase 24 functional integration.** The Docker rerun cleared the database and live browser verification blockers. Project target dates, custom project appearance and a workspace plan collection remain outside the available backend contracts. The verdict covers the tested workflows and existing contract boundaries.
