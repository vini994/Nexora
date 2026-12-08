# Phase 21 — Backend quality assurance and release gate

- Added deterministic demo and benchmark seed profiles and local process orchestration under `scripts/release-*.mjs`. The load runner captures HTTP, PostgreSQL and outbox metrics and explains representative queries. The release runner sequences migration rehearsals, repository checks, live tests and scenario gates.
- Extended the live Kafka integration and agent, task and search E2E suites. Added a role-by-resource authorization matrix, a worker-process crash exercise and an isolated broker interruption test.
- Corrected vector search filter enforcement. Tightened access to project-linked agent runs and approvals, added project access revalidation for agent work and correlated approval execution, actions and audit records. Project-linked approvals use the project-restricted event path, which suppresses workspace-wide approval automation.
- Updated `packages/search/src/providers/postgres-search.provider.ts`, API agent services and run visibility, worker notification handling, `package.json`, `eslint.config.mjs`, `.gitignore`, `.env.example`, README, architecture documents and the load runbook.
- Rehearsed the 14 existing migrations against an empty database and a populated Phase 19 database. The populated rehearsal checks preservation and Phase 20 milestone backfill. The audited release uses the existing database schema and REST operation shapes.

The [backend release report](backend-release-report.md) contains the measured outcomes, decision, performance analysis, release limitations and verification. The [load runbook](../../tests/load/README.md) contains the commands and demo workflow.

The [measurement artifact](phase-21-benchmark.json) records both runs, the query plans, and the consolidated gate outcome. Run `pnpm release:verify` after applying the prerequisites in the load runbook.
