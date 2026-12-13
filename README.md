# NEXORA

NEXORA is a multi-tenant AI operating system for teams. The NestJS API hosts projects, tasks, collaboration, search, meetings, integrations, RAG, agent runs, approvals and notifications. Separate processes run the Kafka workers and Socket.IO gateway. The [Phase 14 audit](docs/development/phase-14-audit.md) records which paths have been exercised and which remain incomplete.

## Frontend

Use Node.js 22.12 or newer and pnpm 10.34.9. To open the imported Figma UI with its local demo data, run from the repository root.

```powershell
pnpm install --frozen-lockfile
pnpm dev:web:demo
```

Open [http://localhost:5173](http://localhost:5173). Demo mode supports the exported interactions with local data and resets on reload.

For live development, copy `apps/web/.env.example` to `apps/web/.env.local`. Start the API and realtime services and add `http://localhost:5173` to the backend's `CORS_ORIGIN`. Run `pnpm dev:web`. Keep the same hostname across browser, API and realtime origins for local cookie authentication. Production builds take public origins from Vite at build time. [Local development](#local-development)

Run `pnpm --filter @nexora/web exec playwright install chromium` once, then `pnpm test:web`. On Windows with Microsoft Edge installed, you can set `$env:PLAYWRIGHT_CHANNEL = 'msedge'` before running the test command. See the [Phase 22.1 record](docs/development/phase-22.1.md) for visual verification and live integration coverage.

For identity code delivery in live mode, configure a verified backend sender with `IDENTITY_EMAIL_API_KEY` and `IDENTITY_EMAIL_FROM`. The [Phase 23 record](docs/development/phase-23.md) covers onboarding and dashboard integration.

The [Phase 24 record](docs/development/phase-24.md) covers the live project controls, task board, dependency graph and product-plan review.

## Local development

Use Node 22.9 or newer, pnpm 10.34.9 and Docker Compose. Run the following from the repository root. Copy the environment template on first setup and replace its local JWT value with a generated secret. The Compose stack supplies PostgreSQL 16 with pgvector, Redis and Kafka. For document transfers between processes, configure an existing S3-compatible bucket and credentials. In-memory storage is process-local.

```sh
cp .env.example .env
pnpm install --frozen-lockfile
docker compose up -d --wait postgres redis kafka
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm build
```

Start each process in its own terminal at the repository root. Node loads the same root environment before Nest initializes.

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/realtime/dist/main.js
```

The API listens on port 3000 and realtime on 3001 by default. Use `/health/live` for process liveness, `/health/ready` for dependency health and `/docs` or `/docs-json` for the HTTP contract.

## Verification

Use a separate disposable database for E2E fixtures. On first setup with the default Compose user, run `docker compose exec -T postgres createdb -U nexora nexora_test`. Set `TEST_DATABASE_URL` in the shell to the test URL in your environment template. For the migration command only, set `DATABASE_URL` to that same URL. In PowerShell a separate test terminal can run the following after exporting `TEST_DATABASE_URL`.

```powershell
$env:DATABASE_URL = $env:TEST_DATABASE_URL
pnpm prisma:migrate:deploy
pnpm lint
pnpm typecheck
pnpm build
pnpm test:unit --runInBand
$env:RUN_LIVE_INFRA_TESTS = 'true'
pnpm test:integration --runInBand
Remove-Item Env:RUN_LIVE_INFRA_TESTS
pnpm test:e2e --runInBand
```

The live integration suite exercises Kafka send/receive, Redis TTLs and PostgreSQL connectivity. E2E suites also invoke consumer entry points directly. See the [migration runbook](docs/runbooks/database-migrations.md) for deployments.

## Scheduled operations

Run the API and worker against the same PostgreSQL database. The worker creates deadline, digest, approval-expiry, integration and search maintenance jobs. API background runners execute jobs that reuse API domain services. Tenant owners and admins can inspect jobs under `/v1/jobs`. New agent runs return a persisted queued run by default. Set `defer: false` in the body to use the synchronous compatibility path. See the [job operations runbook](docs/runbooks/background-jobs.md).

## Product brief planning

Submit a brief or indexed documents to `POST /v1/project-plans`. With API jobs enabled, the existing runner generates a draft, then the API exposes its evidence, dependencies, duplicate candidates and mutation preview. Apply requires explicit approval of the current version. See the [planning API](docs/api/README.md#project-planning) and [Phase 16 record](docs/development/phase-16.md).

## Proactive workspace intelligence

The worker consumes persisted domain events and debounces project recomputation through the durable jobs runner. The API shows evidence, inferred blockers, downstream impact and duplicate work for projects the caller can access. Inferred findings never update a task. Use the [intelligence API](docs/api/README.md#workspace-intelligence) to review findings or request approval for a proposed change.

## Workspace billing

Set `BILLING_PROVIDER=local` to simulate checkout and subscription transitions in development. Workspace owners and admins can inspect and manage billing through `/v1/billing`. The API and worker must share the same configuration for plan limits and Stripe test-mode reconciliation. See the [billing API](docs/api/README.md#workspace-billing) and [Phase 18 setup and recovery guide](docs/development/phase-18.md).

## Enterprise security and governance

The API issues session-backed access tokens and an HttpOnly refresh cookie. Tenant owners can export scoped workspace data, set retention for deleted documents, and schedule deletion. Documents require scanning before the API grants access to the binary. See the [Phase 19 record and setup](docs/development/phase-19.md) and [threat model](docs/architecture/threat-model.md).

## Browser integration

The backend exposes tenant, project, personal work and agent read models under `/v1/dashboards`. The dependency-free `@nexora/api-client` package uses generated OpenAPI types. See the [API integration guide](docs/frontend/api-integration-guide.md) for browser sessions, Socket.IO resynchronization, pagination and document uploads. Run `pnpm openapi:generate` to update the contracts and `pnpm openapi:check` after building to verify them.

## Knowledge workspace

The Phase 25 knowledge workspace uses real document uploads, meeting processing, hybrid search and collaboration. Start PostgreSQL, Redis and Kafka, configure a shared private S3-compatible bucket for the API and worker, and allow the web origin in both API and bucket CORS. Start `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:realtime` and `pnpm dev:web` in separate terminals. The [Phase 25 record](docs/development/phase-25.md) explains local verification and production meeting provider requirements.

## AI Copilot and Agent Command Center

Phase 26 connects the browser to workspace RAG, project intelligence, agent execution and human approval workflows. The [Phase 26 record](docs/development/phase-26.md) covers setup, verification and provider requirements.

## Backend release rehearsal and demo

Phase 21 provides deterministic fixtures, a 100,000-object benchmark profile, and a local release runner. Start the existing Docker infrastructure and use separate databases with the `nexora_release_` prefix. The [load runbook](tests/load/README.md) describes `pnpm release:verify` and the credential-free demo. The [backend release report](docs/development/backend-release-report.md) records measured results and the readiness decision.

The Phase 21.1 gate requires three consecutive successful eight-client benchmarks. See the [release report](docs/development/backend-release-report.md) for the measured decision.

Workspace administration uses the live API in `pnpm dev:web`. See the [Phase 27 provider setup](docs/development/phase-27-provider-setup.md) for OAuth callbacks, Stripe sandbox, email and local billing simulation.

The [Phase 28 verification record](docs/development/phase-28-verification-report.md) links the live product-launch smoke test. The [Phase 28.1 release record](docs/development/phase-28.1.md) includes the fresh cumulative gate and the provider acceptance checklist.

The [full-stack release report](docs/development/full-stack-release-report.md) separates local, infrastructure and production readiness. Staging and production require `EMBEDDING_PROVIDER=openai` and `EMBEDDING_API_KEY`. See the [Phase 29–30 checklist](docs/development/phase-28.1-provider-checklist.md) for sandbox configuration and verification.
