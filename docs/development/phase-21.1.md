# Phase 21.1 — Hybrid search release remediation

The Phase 21 search workload remained unchanged at 104,480 searchable objects, eight concurrent clients and 25 requests per client per scenario. The release gate now requires three consecutive successful runs of that workload.

## Changes

- Added GIN trigram indexes for live task titles, descriptions and comment content. The predicates still use case-insensitive substring matching. The existing full-text indexes remain available for full-text predicates.
- The exact vector query converts its text parameter through a scalar InitPlan and evaluates cosine distance once per eligible chunk. It materializes the limited scoped result before deriving the similarity score. Existing tenant, project, status, author and date rules still apply before candidate selection.
- Search authorization reads only the active membership fields it uses. Owners and admins skip the role-permission table lookup because their existing search policy grants every supported entity type. Other roles still resolve live permissions and project memberships. No result or embedding cache was introduced.
- The optional local profiler measures the API pipeline without logging query text or auth data. The benchmark reports common and varied query cohorts and checks that every known vector and hybrid fixture result ranks first.

## Files and migration

The search implementation lives in `packages/search/src/providers/postgres-search.provider.ts` and `apps/api/src/modules/search/search.service.ts`. The [migration](../../prisma/migrations/20261208000000_phase211_search_trigram/migration.sql) enables `pg_trgm` and builds three partial indexes. It preserves existing rows. Index builds require a deployment window appropriate for write locks and table size. No REST, DTO or event shapes changed.

Release tooling changes are in `scripts/release-search-profile.mjs`, `scripts/release-benchmark.mjs`, `scripts/release-benchmark-gate.mjs`, `scripts/release-local.mjs`, `scripts/release-migrations.mjs`, `scripts/release-verify.mjs` and `package.json`.

## Evidence and commands

The [backend release report](backend-release-report.md) records the decision, measurements, tests and limitations. The [runbook](../../tests/load/README.md) documents the reproducible setup. Use `pnpm release:verify` after preparing the isolated databases.
