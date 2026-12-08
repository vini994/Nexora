# NEXORA development instructions

NEXORA is an AI Operating System for Teams. The project owner identifies Phase 13 as the implementation baseline. Continue development in the existing repository and preserve its architecture. Apply principal software engineering, SaaS architecture, AI engineering and security judgment to each phase.

## Architecture

Work within the pnpm TypeScript monorepo and its shared `@nexora` packages. Reuse the NestJS API, background worker and Socket.IO realtime application. Preserve PostgreSQL, Prisma, pgvector, Redis, Kafka, the transactional outbox, idempotent consumers and dead-letter queues (DLQs). Retain OpenTelemetry, Jest, Swagger/OpenAPI, multi-tenant JWT authentication and RBAC. Build on the existing RAG, AI provider, agent, approval, integration and notification services.

## Phase implementation

1. Before implementing each phase, inspect the actual repository, applicable AGENTS.md instructions, schema, migrations, modules, contracts, tests and documentation.
2. Preserve working features. Reuse existing services and abstractions and avoid duplicate implementations.
3. Implement only the requested phase. Start a subsequent phase only when separately requested.
4. Maintain strict TypeScript, modular NestJS architecture, consistent naming, dependency injection, validation and centralized error handling.
5. Enforce tenant isolation and server-side authorization across HTTP, WebSocket, database, cache, search, worker and agent operations.
6. Use transactional outbox events, idempotency, bounded retries and DLQ handling wherever asynchronous operations are required.
7. Enforce agent policies, approval requirements and AI budget controls on every applicable execution path.
8. Use backward-compatible migrations. Never reset databases containing existing data or run destructive production commands.
9. Never hardcode secrets, API keys, tenant IDs, production credentials or billing prices.
10. Implement real business behavior. Fake implementations, hardcoded success responses and placeholder business logic are prohibited. Deterministic providers are permitted only for explicit local development and testing.
11. Implement unit, integration, security and end-to-end tests appropriate to the phase.
12. Update OpenAPI documentation, environment templates, README and architectural documentation for the phase.
13. Justify any additional infrastructure or dependency.
14. Do not create `apps/web` or implement any frontend before Phase 22. The project owner will provide separate UI design instructions.
15. Deliver the implementation in the repository. A plan alone does not fulfill a phase request.

## Verification and reporting

At the end of each phase, run the relevant existing verification commands. Maintain `docs/development/phase-N.md` for each phase, substituting the phase number for N. Include the following in the phase record and completion report.

- Completed features
- Files created and modified
- Database migrations
- API and event contract changes
- Security considerations
- Actual test results, clearly distinguishing passed, failed and unexecuted checks
- Commands required to run and verify the implementation
- Remaining blockers or limitations

Report incomplete functionality as incomplete.
