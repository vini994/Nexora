# API domain modules

Each directory contains a NestJS domain module. HTTP handlers delegate to services for tenant and project authorization, persistence and orchestration. See the [API guide](../../../../docs/api/README.md) and the Phase 14 audit for verified behavior.

The billing module handles provider sessions, webhook admission, subscription reconciliation and tenant billing reads. Entitlement checks and atomic AI reservations are shared through `@nexora/database`.

The dashboards module assembles bounded, authorized workspace, project, personal and agent views using the existing domain access rules. The [browser integration guide](../../../../docs/frontend/api-integration-guide.md) describes the REST and realtime contracts.
