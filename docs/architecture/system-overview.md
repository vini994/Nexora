# System Overview

## High-Level Architecture

Nexora is designed as a multi-tenant AI Operating System for Teams using four primary runtime pillars:

1. **Modular Monolith API (`apps/api`)**
   - Handles synchronous HTTP/REST requests, authentication, tenant isolation, and domain orchestration.
   - Domain modules (projects, tasks, dependencies, comments, meetings, documents, GitHub, calendar, notifications, semantic search, AI/RAG, AI agents, human approvals, audit logs) live under `apps/api/src/modules/` with strict module boundaries.
2. **Worker Process (`apps/worker`)**
   - Executes asynchronous workloads: Kafka event consumption, document ingestion, embeddings/RAG indexing, LLM agent runs, and external syncs.
3. **Realtime Process (`apps/realtime`)**
   - Manages stateful WebSocket connections for live updates, presence, notifications, and streaming AI responses.
4. **Event Bus (`packages/events` + Kafka)**
   - Decouples domain state transitions from side effects and cross-process communication using typed `DomainEventEnvelope` messages.

## Infrastructure Dependencies

- **PostgreSQL + Prisma**: Primary relational store for multi-tenant transactional data.
- **Redis**: Caching, distributed locks, rate limiting, and WebSocket pub/sub adapter.
- **Kafka**: Durable event streaming backbone between `api`, `worker`, and `realtime`.
- **OpenTelemetry + Pino**: Structured JSON logging with `requestId`, `traceId`, and `spanId` correlation.
