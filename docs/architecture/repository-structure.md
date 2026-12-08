# Repository structure

The pnpm workspace contains three Nest applications in `apps`. The API owns HTTP modules, the worker owns event handlers and the realtime service owns the Socket.IO gateway and presence.

Shared packages under `packages` are auth, common, config, contracts, database, events, integrations, intelligence, observability, redis, search and storage. Prisma schema and deployment SQL live under `prisma`. Jest configurations and unit, integration and E2E suites live under `tests`. Compose runs the local infrastructure. The [audit](../development/phase-14-audit.md) maps implementation evidence to feature status.

The `@nexora/api-client` package contains the browser ESM client and OpenAPI-generated types. Generation scripts live under `scripts`. Integration guidance lives in `docs/frontend`.
