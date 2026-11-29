# API Documentation

- **API Base Versioning:** `/v1` (URI versioning enabled by default; health probes support both `/health/*` and `/v1/health/*`).
- **Swagger UI:** `GET /docs` (when `SWAGGER_ENABLED=true`)
- **OpenAPI JSON:** `GET /docs-json`

## Phase 2 Endpoints

- **Auth (`/v1/auth`)**
  - `POST /v1/auth/register` — Register user (+ optional initial tenant as `OWNER`)
  - `POST /v1/auth/login` — Authenticate and receive JWT (`sub`, `tid`, `iss`, `aud`, `exp`)
  - `POST /v1/auth/switch-tenant` — Switch active tenant context (verified against active membership)
- **Users (`/v1/users`)**
  - `GET /v1/users/me` — Current user profile and active memberships
  - `PATCH /v1/users/me` — Update current user profile (`name`, `avatarUrl`)
- **Tenants (`/v1/tenants`)**
  - `POST /v1/tenants` — Create tenant and assign creator as `OWNER`
  - `GET /v1/tenants/current` — Get current tenant (`tenant.read`)
  - `GET /v1/tenants/:tenantId` — Get tenant by ID (strictly enforces `tenantId === actor.tenantId`)
- **Memberships (`/v1/memberships`)**
  - `GET /v1/memberships` — List memberships for current tenant (`membership.read`)
  - `POST /v1/memberships` — Add user to current tenant (`membership.manage`)
  - `PATCH /v1/memberships/:membershipId/role` — Change member role (`membership.manage`, prevents self-elevation & cross-tenant access)
  - `DELETE /v1/memberships/:membershipId` — Remove member (`membership.manage`, protects last `OWNER`)
- **Audit (`/v1/audit-logs`)**
  - `GET /v1/audit-logs` — List tenant-scoped audit logs (`audit.read`)

## Phase 3 Endpoints

- **Projects (`/v1/projects`)**
  - `POST /v1/projects`, `GET /v1/projects` (cursor pagination), `GET /v1/projects/:projectId`
  - `PATCH /v1/projects/:projectId`, `POST /v1/projects/:projectId/archive`, `POST /v1/projects/:projectId/restore` (optimistic concurrency via `version`)
  - `GET /v1/projects/:projectId/members`, `POST /v1/projects/:projectId/members`, `DELETE /v1/projects/:projectId/members/:userId`
- **Tasks & Dependencies (`/v1/tasks`)**
  - `POST /v1/tasks`, `GET /v1/tasks` (cursor pagination & filters), `GET /v1/tasks/:taskId` (includes subtasks)
  - `PATCH /v1/tasks/:taskId`, `PATCH /v1/tasks/:taskId/assign`, `PATCH /v1/tasks/:taskId/status`, `DELETE /v1/tasks/:taskId` (optimistic concurrency via `version`)
  - `POST /v1/tasks/:taskId/dependencies`, `DELETE /v1/tasks/:taskId/dependencies/:dependencyId`
  - `GET /v1/tasks/:taskId/dependencies` (direct + upstream traversal), `GET /v1/tasks/:taskId/dependents` (direct + downstream traversal)
  - `GET /v1/tasks/:taskId/impact` (downstream impact analysis), `GET /v1/tasks/project/:projectId/topological-order`

## Standardized Error Format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": []
  },
  "meta": {
    "requestId": "...",
    "timestamp": "2026-11-12T15:00:00.000Z",
    "path": "/v1/...",
    "statusCode": 400
  }
}
```
