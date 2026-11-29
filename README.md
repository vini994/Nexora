# Nexora

Production-grade AI Operating System for Teams.

> **Current Stage:** Phase 0 — Repository Architecture & Engineering Foundation.

## Architecture

Nexora follows a **Modular Monolith + Worker Processes + Realtime Process + Event Bus** architecture:

- **`apps/api`**: NestJS HTTP API hosting modular domain boundaries, health probes, request tracing, and centralized error handling.
- **`apps/worker`**: Background worker process for asynchronous jobs, Kafka consumers, AI/RAG pipelines, and scheduled tasks.
- **`apps/realtime`**: WebSocket gateway process for live collaboration, notifications, and agent streaming.
- **`packages/*`**: Shared foundation libraries (`config`, `database`, `events`, `auth`, `observability`, `contracts`, `common`).

See [docs/architecture/system-overview.md](docs/architecture/system-overview.md) and [docs/adr/ADR-001-modular-monolith.md](docs/adr/ADR-001-modular-monolith.md).

## Prerequisites

- Node.js >= 22
- pnpm >= 10
- Docker & Docker Compose (for local PostgreSQL, Redis, Kafka)

## Getting Started

```bash
# 1. Install dependencies
pnpm install

# 2. Generate Prisma Client
pnpm prisma:generate

# 3. (Optional) Copy environment template
cp .env.example .env

# 4. Start local infrastructure (PostgreSQL, Redis, Kafka, Kafka UI)
pnpm docker:up

# 5. Run the API locally
pnpm dev:api
```

## Verification Commands

```bash
pnpm lint          # ESLint across workspace
pnpm typecheck     # TypeScript strict type checking
pnpm test:unit     # Unit tests
pnpm test:integration
pnpm test:e2e      # E2E smoke tests
pnpm build         # Build all packages and apps
```

## Health & API Endpoints

- `GET /health/live` & `GET /v1/health/live` — Liveness probe (independent of external services)
- `GET /health/ready` & `GET /v1/health/ready` — Readiness probe (checks PostgreSQL, Redis, Kafka)
- `GET /docs` & `GET /docs-json` — Swagger UI and OpenAPI JSON specification

## Database Migrations

```bash
pnpm prisma:migrate:dev -- --name <migration_name>
pnpm prisma:migrate:deploy
pnpm prisma:migrate:status
```

See [docs/runbooks/database-migrations.md](docs/runbooks/database-migrations.md).
