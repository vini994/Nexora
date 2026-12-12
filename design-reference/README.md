# NEXORA frontend

React, TypeScript, Vite, Tailwind v4, React Router (data mode), and TanStack Query. The Paper & Violet theme is in `src/index.css`. The seeded Studio North workspace opens immediately in demo mode. Switch to North Labs to exercise the empty workspace and viewer controls.

```sh
pnpm install
pnpm dev
pnpm exec tsc --noEmit && pnpm build
```

Set `VITE_NEXORA_API_ORIGIN` to an API origin **without** `/v1`. `src/api.ts` is the single typed frontend adapter; it accepts direct JSON or `{ data }` responses. The adapter was built against the brief, not a published `@nexora/api-client` schema. Confirm response wrappers and field names against that package before live rollout. Bearer credentials are in memory only. The real API must allow credentialed auth requests and set the refresh cookie; expose `Retry-After` to cross-origin clients. In mock mode no external integrations, transcription, agent actions, background jobs, or shared persistence are performed. Mock mutations reset on hard reload; switching workspaces keeps independent in-memory data until sign-out.

## Routes, endpoints, and permissions

All paths below are relative to `/v1`. Write controls have separate permission checks; the API must enforce permissions independently of the UI.

| UI | Endpoint(s) | Permission |
| --- | --- | --- |
| `/login`, `/register` | `POST /auth/login`, `/auth/register`, `/auth/refresh` | Public auth |
| Shell and account | `GET /users/me`, `POST /auth/switch-tenant`, `POST /auth/logout`, `GET/PATCH /notifications` | Signed in. Approval badge: `agent.approve` |
| `/` Dashboard | `GET /dashboards/tenant`, `/members`, `/meetings`, `/activities` | `project.read` + `task.read`; AI brief subject to access and expiration |
| `/projects` | `GET /dashboards/projects`, `GET/POST /projects` | `project.read` + `task.read`; writes `project.write` |
| Project board / list | `GET /projects/{id}`, `GET /dashboards/projects/{id}`, `GET/POST /tasks`, `PATCH /tasks/{id}` | `project.read`, `task.read`; writes `task.write` |
| Project settings and member assignments | `GET /members`, `PATCH /projects/{id}` (archive, restore, member IDs) | `project.write`; **verify** dedicated member routes |
| Project dependencies | `GET /dashboards/projects/{id}/graph?kind=nodes\|edges`, `GET /tasks/{id}/impact`, `POST /tasks/{id}/dependencies` | `task.read`; writes `task.write`; **verify** task dependency/impact payloads |
| Project risks | `GET/POST /ai/risk-analysis/{projectId}` | `ai.query` |
| Project activity | `GET /activities?projectId=…` | `project.read` |
| Task drawer | `GET/PATCH /tasks/{id}`, `GET/POST /comments`, `GET /members` | `task.read`; editing and commenting `task.write` |
| `/tasks` My Tasks | `GET /dashboards/work`, `/work/tasks`, `/tasks` (workspace exception links) | `task.read` |
| `/meetings`, `/meetings/{id}` | `GET/POST /meetings`, `GET /meetings/{id}`, `POST /tasks` for conversion | Signed in; creation/conversion mapped to `task.write` — **verify** meeting-specific permissions |
| `/documents`, `/documents/{id}`, project documents | `GET /documents`, `GET /documents/{id}`, `POST /documents/upload-url`, signed `PUT`, `POST /documents/{id}/confirm`, `GET /documents/{id}/download-url` | `document.read`, `document.upload` |
| Copilot | `POST /ai/rag` | `ai.query` |
| `/agents` Runs and approval inbox | `POST /agents`, `GET /dashboards/agents/runs`, `GET /dashboards/agents/approvals`, `POST /agents/approvals/{id}` | `agent.execute` or `agent.approve` by view; **verify** action paths and step trace endpoint |
| `/automations` | `GET/POST /notifications/automations`; static digest preview | Signed-in read, `admin` writes in mock; **verify** rule endpoints, permissions, and digest preview |
| `/settings/members` | `GET/PATCH /members` | Signed-in read, `admin` role changes in mock; **verify** endpoints and permission names |
| `/settings/integrations` | `GET /integrations`, `POST /integrations/{id}/connect`, `/sync`, `DELETE /integrations/{id}` | `admin`; **verify** provider OAuth return URL and exact action contracts |
| `/settings/notifications` | `GET/PATCH /notifications/preferences` | Signed in; **verify** preference fields |
| `/settings/ai-budget` | `GET /dashboards/ai/usage`, `PATCH /ai/budget` | `ai.query`; tenant budget/totals and edits use `ai.manage_budget` |
| `/settings/audit-log` | `GET /audit-logs` | `admin`, read-only |
| `/settings/security` | `GET /auth/sessions`, `DELETE /auth/sessions/{id}` | Signed in, own sessions |
| Cmd/Ctrl+K | `GET /search?q=…&type=…` | Signed in, results scoped to tenant and API permissions |

## Production verification

- Realtime is a mocked socket transport even with an API origin. **Verify** Socket.IO namespace/path, heartbeat cadence, subscription acknowledgment, and resource version semantics before swapping the transport. No mock event is treated as authoritative data.
- **Verify** the live storage service exposes the signed headers and allows cross-origin `PUT` with `Content-Type` and `If-None-Match`. Storage uploads deliberately omit `Authorization`; meeting recordings use URLs only because file upload is unconfirmed.
- **Verify** the approval tool action routes and execution transition rules. Step trace uses run statuses and returned tool-call history; the mock simulates rather than dispatches external actions.
- **Verify** whether the dashboard supplies endpoint-specific section error metadata beyond the independent dashboard, meeting, and activity requests. **Verify** notification inbox read state and logout contracts.
- The frontend models role-based access for testing. Map the `admin` shorthand and all real API permission grants to `/users/me` prior to deployment.
