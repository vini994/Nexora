# Phase 28 verification report

The final Phase 27 commit is `d986155`. Phase 28 uses the existing Prisma models, generated OpenAPI client, Kafka workflows, React UI and isolated Figma export. The [requirement matrix](phase-28-matrix.md) records verification at the phase and feature level. The [full-stack release report](full-stack-release-report.md) tracks the aggregate decision.

## Checkpoints

1. **Baseline and migration rehearsal.** Inspected the phase records, feature mapping, git history, Prisma model families and migration chain, the typed browser adapters, the authoritative Figma source and the existing test harnesses. Started the unchanged 18-check release runner with four disposable databases and provisioned a fifth for the browser demonstration.
2. **Remediation.** Added a source-backed deterministic planner under the existing local AI provider because the ordinary text response could never validate as a project plan. It labels effort assumptions, leaves skill and owner suggestions unset when unavailable, and sequences explicitly ordered brief clauses. Production keeps the existing paid provider, schema validation, budget and approval checks. Exposed regeneration and comparison on the live plan editor through existing typed operations. Delayed the integration list request until the OAuth callback settles so an earlier response cannot restore a disconnected state. Fixed inherited formatting errors that blocked the release check.
3. **Integrated demo.** The live harness launches API, worker, Socket.IO and Vite against actual PostgreSQL, Redis and Kafka. It uses deterministic AI and no credentialed external actions. It checks registration, workspace creation, approved project persistence, dependency impact from a comment, notifications, protected mitigation, review, execution, audit and cross-tenant denial.
4. **Cumulative validation.** Collect original release-run output, the paired screenshot comparison, untouched benchmark artifacts and post-fix targeted reruns. A checkpoint can pass independently of the release gate.

## Changes

- `packages/intelligence/src/providers/deterministic-project-plan.ts`, the local provider and the planning job service add an internal planning purpose. The provider has a new unit test.
- `apps/web/src/client/project-api.ts` and `apps/web/src/features/Planning.tsx` add version comparison and regeneration. `apps/web/tests/phase-28-live.mjs` adds the loopback full-stack smoke harness.
- Kafka topic provisioning and consumer startup retry transient transport and metadata failures with bounded backoff. Permanent admission errors still fail immediately. Live infrastructure tests honor configured loopback brokers. The durable-jobs child-process fixture cleans up the exact test job even if interrupted.
- Formatting-only cleanup fixes the inherited release gate failure. No database migration, public API shape or realtime event version change was introduced.

## Run locally

Use the local Docker infrastructure, four disposable release databases named `nexora_release_*`, and the environment described in [the load runbook](../../tests/load/README.md). For ordinary application use start `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:realtime`, and `pnpm dev:web` in separate terminals.

```powershell
docker compose up -d postgres redis kafka
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm build
pnpm release:verify
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm test:web --output=test-results/phase28-browser --workers=1
# Set DATABASE_URL to a fifth isolated local nexora_release_phase28_demo_* database.
pnpm prisma:migrate:deploy
node apps/web/tests/phase-28-live.mjs
```

Set `NEXORA_REFERENCE_URL` to the isolated reference Vite preview to enable parity checks. See [Phase 22.1](phase-22.1.md) for the reference build commands. The browser demo expects free loopback ports 33280, 33281 and 5288 and a migrated isolated database. Set `PHASE28_KAFKA_PORT` to use an alternative dedicated local broker. Its evidence is written to `test-results/phase28-demo.json`.

## Verification log

The release report records passed, failed and unexecuted checks. Browser fixtures, live local services and credentialed provider checks are tracked separately. No provider credentials were supplied for a credentialed rollout.

## Phase 28.1 follow-up

The post-fix `pnpm release:verify` invocation passed all 18 checks in one run on isolated PostgreSQL, Redis and Kafka. It included 190 passing unit tests, 7 live infrastructure tests and 236 backend E2E tests. All 3,600 benchmark requests succeeded and the three search p95 measurements were 671.35, 495.76 and 524.87 ms. This supersedes the original cumulative gate result while retaining its failure history. [Current phase record](phase-28.1.md) · [Benchmark evidence](phase-28.1-benchmark.json)

The two-user operations harness passed eight stages on the live local services. It covered invitation, tenant switching, Kanban conflict and realtime recovery, notification preferences, local billing, automation rules, retention, audited exports and AI budget persistence. See the [Phase 28.1 record](phase-28.1.md) for the credentialed and live coverage that remains open.

The signed upload fix passed the storage unit suite and the live RustFS browser check. The latter verified document and recording bytes, asynchronous processing, meeting conversion, search, cross-tenant denial and realtime collaboration.
