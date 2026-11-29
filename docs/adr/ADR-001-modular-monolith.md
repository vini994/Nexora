# ADR-001: Modular Monolith over Premature Microservices

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Nexora connects many tightly related domains: projects, tasks, dependencies, comments, meetings, documents, GitHub, calendar, notifications, semantic search, AI/RAG, AI agents, human approvals, and audit logs. Splitting each domain into an independent microservice in Phase 0 would introduce distributed transactions, network latency, schema duplication, deployment complexity, and slower iteration before domain boundaries have stabilized.

## Decision

We adopt a **Modular Monolith + Worker Processes + Realtime Process + Event Bus** architecture:

1. All synchronous domain logic lives in `apps/api` organized into strictly bounded NestJS modules.
2. Heavy/async workloads (AI/RAG, ingestion, webhooks, scheduled syncs) run in `apps/worker`.
3. Stateful WebSocket connections run in `apps/realtime`.
4. Cross-process and asynchronous communication flows through typed domain events (`@nexora/events` / Kafka) and shared contracts (`@nexora/contracts`).

## Consequences

- **Positive:** Single transactional database for core state, zero-overhead in-process module calls, simple local development, fast refactoring of domain boundaries, and clear extraction seams (module + event contracts) when a specific domain later requires independent scaling.
- **Negative:** Requires discipline to enforce module boundaries (no cross-module direct table access or circular imports) via code review and lint rules.
