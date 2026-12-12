# Phase 22.1 — Figma UI replication and frontend architecture

**READY for Phase 23 API integration.** The imported application provides the design walkthrough and the live application foundation. Remaining live workflows are listed below.

## Delivered

`@nexora/web` is a React, Vite, and strict TypeScript application in the existing workspace. It imports the Figma layout, Paper & Violet theme, icons, SVG art, favicon, and component markup. The original export stays available as the reference for future comparisons.

The route tree includes the dashboard, login and registration, projects with board/list, dependencies, documents, risks and activity tabs, personal tasks and task drawers, meeting list and detail, document library and detail, agents and approvals, automations, all six settings sections, and the wildcard fallback. The shell retains workspace switching, account, notifications, keyboard search, Copilot, and the mobile navigation. The [design inventory](../frontend/figma-design-inventory.md) has the full screen and interaction list.

- `apps/web/src/app/` contains the router, authenticated shell, and session bootstrap. `features/` contains the imported screens. `shared/` contains UI primitives, form utilities, view types, and TanStack Query hooks. The imported CSS lives at `apps/web/src/index.css`.
- `apps/web/src/client/` contains environment validation, the generated typed API client adapter, view-model mappings, centralized error translation, and Socket.IO transport. `src/demo/` contains the opt-in fixture transport. Demo mode runs only under Vite's development server.
- `apps/web/tests/` contains Playwright route, interaction, session and visual parity tests. The root scripts `dev:web`, `dev:web:demo` and `test:web` build the browser-facing workspace packages before launching. Workspace lint, build and typecheck include the web application.
- Root changes cover workspace scripts, the lockfile, lint and format scope for the immutable export, and ignored local test artifacts. The frontend environment template, README and [API integration guide](../frontend/api-integration-guide.md) document setup. This phase adds zero migrations and zero REST or event contract changes.

## Live integration scope

| State    | Flows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Wired    | Sign-in, registration, refresh, tenant switch, current-session sign-out and session management. Authorized dashboard and personal work reads, projects and task detail, comments and dependency graph reads, meetings and document reads, signed download, notifications and mark-all-read, search, scoped Copilot, member list and AI usage.                                                                                                                                                                                              |
| Limited  | Dashboard overdue preview is bounded by the server. Workspace-wide health and high-risk task totals have unavailable states. Project activity uses the project entity filter. The registration form can create a user without a workspace following the existing API contract.                                                                                                                                                                                                                                                             |
| Deferred | Project, task, comment and dependency writes, detailed impact and risk analysis, meeting processing and conversion, upload/scan, agent run and approval workflows, automations, OAuth, mutable notification preferences, budget editing, membership edits and full audit history. These interactions remain available for the design walkthrough in demo mode. Live views gate writes or show an explicit pending state. The [feature-to-API map](../frontend/feature-api-mapping.md) describes the contracts and gaps for follow-on work. |

The browser keeps bearer credentials in memory and uses the server refresh cookie. The generated client guards workspace changes. TanStack Query keys include user and tenant, and the shell cancels and clears state on tenant, role or session changes. Socket.IO uses the active token and tenant, checks protocol/subscription responses, deduplicates versioned invalidation hints, and refetches authorized snapshots on reconnect. The server remains responsible for authorization. Live environment variables accept trusted HTTPS origins and loopback HTTP for development.

## Local commands

From the repository root in PowerShell or a shell with pnpm. Use Node.js 22.12 or newer.

```powershell
pnpm install --frozen-lockfile
pnpm dev:web:demo
```

Open [http://localhost:5173](http://localhost:5173). For the live connection, copy the web environment template, start the repository API/realtime services, and allow `http://localhost:5173` in the backend's `CORS_ORIGIN`.

```powershell
Copy-Item apps/web/.env.example apps/web/.env.local
pnpm dev:web
```

```powershell
pnpm --filter @nexora/web exec playwright install chromium
pnpm test:web
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
```

To reproduce the standalone comparison, build and serve the export in a temporary directory.

```powershell
$figmaPreview = Join-Path $env:TEMP ("nexora-figma-" + [guid]::NewGuid().ToString("N"))
Copy-Item -LiteralPath design-reference -Destination $figmaPreview -Recurse
pnpm --dir $figmaPreview install --frozen-lockfile --ignore-scripts
pnpm --dir $figmaPreview build
pnpm --dir $figmaPreview preview --host 127.0.0.1 --port 4174 --strictPort
```

In a second terminal, set `NEXORA_REFERENCE_URL` to opt in to screenshot parity.

```powershell
$env:NEXORA_REFERENCE_URL = 'http://127.0.0.1:4174'
pnpm test:web --output=test-results/phase-22.1-release
```

Windows can use the installed Edge channel by setting `$env:PLAYWRIGHT_CHANNEL = 'msedge'`. Screenshots and traces are saved under `apps/web/test-results/`.

## Verification

Visual comparisons use the isolated Figma production preview and the workspace demo server in Microsoft Edge 158 on Windows. Captures fix time, timezone and device scale, and wait for fonts and query-driven badges. Both full-page viewports use 35 states, including 28 URL states and seven overlays. The comparison requires identical dimensions and permits up to four pixels with at most two levels of channel difference for antialiasing. Animation is disabled during capture. The imported CSS retains the reference animation and reduced-motion rules.

The initial comparison caught a project-card text-rendering difference, corrected by restoring the original text markup. Live mode adds an integration status notice and the permission, unavailable and no-workspace states described above. The demo preserves the visual layouts and seeded interactions. The final capture set is in [the local screenshot output](../../apps/web/test-results/phase-22.1-release/).

| Check                                                                                  | Result                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual parity                                                                          | Passed both viewport tests. 69 of 70 screenshot pairs were pixel-identical. The desktop project documents listing differed by two antialiased pixels with a maximum channel difference of two.                                                                                                                                    |
| Workspace lint, typecheck and build                                                    | Passed. The production web bundle is about 1.01 MB minified and 252 KB gzip. Vite reported its large-chunk warning.                                                                                                                                                                                                               |
| Frontend browser behaviors                                                             | Passed, 4 tests. The route smoke test covered 28 URLs. The stabilized keyboard-search and tenant-switch test passed three additional runs. Other checks exercised task drawer and keyboard search, scoped tenant switching, mobile navigation, upload picker, approval confirmation, protected deep links and session revocation. |
| Export, asset and production fixture checks                                            | Passed. SHA-256 matched all 39 original export files against the reference build inputs and matched the copied favicon. The production JS marker scan found no fixture workspace names or mock upload URLs. A build with demo mode and a development NODE_ENV also excluded fixtures.                                             |
| Backend unit suite                                                                     | Passed, 184 tests across 28 suites. Jest reported a forced worker exit after tests passed.                                                                                                                                                                                                                                        |
| OpenAPI drift                                                                          | Passed.                                                                                                                                                                                                                                                                                                                           |
| Live backend browser integration, backend integration/E2E and performance release gate | Unexecuted in this UI phase. Browser live authentication tests use intercepted HTTP responses with the documented wire shapes.                                                                                                                                                                                                    |
