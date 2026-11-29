# Repository Structure

Nexora uses a `pnpm` workspace monorepo. Turborepo is intentionally omitted in Phase 0 because `pnpm -r` provides deterministic topological builds and scripts without extra tooling overhead; it can be added later if remote caching becomes valuable.

```text
nexora/
├── apps/
│   ├── api/                 # NestJS modular monolith HTTP API
│   ├── worker/              # NestJS background worker process
│   └── realtime/            # NestJS WebSocket realtime process
├── packages/
│   ├── auth/                # Auth decorators, actor/tenant context foundation
│   ├── common/              # RequestId middleware, AppException, AllExceptionsFilter
│   ├── config/              # Zod-validated environment configuration
│   ├── contracts/           # Shared Zod schemas and TypeScript contracts
│   ├── database/            # PrismaService and DatabaseModule
│   ├── events/              # EventBus abstraction and KafkaEventBus
│   └── observability/       # Pino structured logger and OpenTelemetry SDK
├── prisma/
│   ├── schema.prisma        # Prisma schema
│   └── migrations/          # Database migrations
├── infrastructure/
│   ├── docker/              # Production Dockerfiles (future phases)
│   ├── terraform/           # IaC modules (future phases)
│   ├── kubernetes/          # K8s manifests (future phases)
│   └── helm/                # Helm charts (future phases)
├── tests/
│   ├── unit/                # Fast isolated unit tests
│   ├── integration/         # NestJS module integration tests
│   ├── e2e/                 # HTTP/App end-to-end smoke tests
│   └── load/                # Load testing suites (future phases)
├── docs/
│   ├── architecture/        # System and repository documentation
│   ├── api/                 # API specs (future phases)
│   ├── adr/                 # Architecture Decision Records
│   └── runbooks/            # Operational runbooks
└── .github/workflows/       # CI pipelines
```
