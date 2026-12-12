# Phase 22.0 — Figma source analysis and backend integration mapping

**READY for Phase 22.1 component import.** The authoritative export builds in isolation and the current API contracts pass their drift check. The live flows listed under Open decisions require resolution before those controls can be enabled. Phase 22.0 ends with analysis and documentation.

## Completed deliverables

- [Figma design inventory](../frontend/figma-design-inventory.md) records the 13 screen entries and wildcard, nested components, interactions, styling, assets, dependency versions and simulations.
- [Feature-to-API mapping](../frontend/feature-api-mapping.md) records existing REST operations, payload differences, permission boundaries, realtime events and unsupported interactions.
- This phase record defines the Phase 22.1 import sequence, acceptance checks and remaining work. Files created are the two linked inventories and `docs/development/phase-22.0.md`. There are no migrations, API/event contract changes or application changes.

Reviewed the root and export `AGENTS.md`, export source and Make build metadata, [frontend integration guide](../frontend/api-integration-guide.md), generated OpenAPI wire schemas and client operations, controllers/DTOs and relevant services, realtime contracts/gateway, and the [backend release report](backend-release-report.md). The 18 passed Phase 21.1 checks are prior release evidence.

## Phase 22.1 import sequence

1. Create the pnpm workspace application under `apps/web` using the existing `apps/*` workspace glob. Copy the entry modules, component files, styles, browser types and favicon from the export. Preserve route structure, component markup, theme tokens, inline SVGs, keyboard affordances, responsive CSS and interaction states. Use a conventional Vite React/Tailwind v4 config and explicit HTML metadata. Keep Make preview/deployment scripts and their separate lockfile in the reference. Retain an SPA history fallback for direct links. Establish build and route parity on these copied sources before splitting modules or changing presentation.
2. Keep the visual types and TanStack Query hooks as an adapter boundary. Replace the exported `api.ts` path construction with typed `@nexora/api-client` operations and explicit wire-to-view mappers. Use browser-safe contracts and a Socket.IO 4.x client aligned with `apps/realtime`. Keep fixture mode opt-in for local development/testing and require a trusted configured API origin for live mode. Retain the native file picker, drop and progress handling with real signed storage transport.
3. Integrate session bootstrap, tenant switching, sign-out, errors and scoped subscriptions first. Then wire read-only lists/details and dashboards, versioned project/task mutations and comments, meeting and file workflows, and finally agent/admin side effects. Gate controls on actual permissions and resource access while allowing server authorization to decide each request. Replace the prototype polling and fake write transitions with contract-driven state. Use existing fallback components for absent or limited data.
4. Verify parity on direct entry and refresh for all exported URLs, including project tabs, task drawers and approval query state. At minimum, check desktop and mobile breakpoints, keyboard search/dialogs, board drag and keyboard alternative, pagination, loading/empty/error/retry, and reduced motion. Against a live local backend, exercise a permitted and a restricted tenant/project, logout/revocation, switching during requests, socket reconnect/resync, conflicting edits, upload/scan/download, meeting conversion and approval replay. Check the production bundle for browser-safe dependencies and verify no demo transport is selected on missing live configuration.

## Open decisions and environment prerequisites

| Affected flow                     | What must be resolved before live use                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New registration                  | The form has name/email/password only. The API can create a user without a workspace. Choose an authorized onboarding route or supply a design for workspace creation. Existing-user sign-in and switching use existing contracts.                                                                                                                         |
| Dashboard and project filters     | No workspace AI brief or launch-health percentage, and no exact high-risk task count/filter or full overdue filter. Decide which presentation can use existing bounded previews and project health, and which metrics need product or contract work. Never turn partial lists into totals.                                                                 |
| Project settings and activity     | Target date and persisted icon/color are absent. Project members require explicit roles and separate operations. Full child-resource project timeline lacks a scoped query. Resolve those semantics before promising parity.                                                                                                                               |
| Files and meetings                | Upload requires a project. Enable project selection for live uploads. Verify signed storage CORS, supported file limits, processing status and playback from an approved recording host in the integration environment.                                                                                                                                    |
| Automations and settings          | Enable/pause and read-only digest preview lack contracts. The export's generic trigger/operator/channel picker differs from real evaluator capabilities. The Document mute and session device label lack matching fields. Audit search over the full history lacks server filters/cursor. Use the mapping to scope supported controls.                     |
| OAuth and deployment              | Connect requires configured test integrations, an approved browser redirect and callback handling. Configure trusted API/realtime origins and authenticated browser cookie behavior. Production Figma font parity depends on permitted Google Fonts access or approved local assets. Standalone site metadata must be supplied when dropping Make plugins. |
| Features without visual reference | Planning, billing, governance, job monitoring, intelligence lifecycle and account recovery/invitations exist in the API without corresponding exported screen flows. Their UI requires a design and separate scope.                                                                                                                                        |

Security considerations for the import include memory-only access tokens, browser-controlled refresh cookies, permission-scoped query keys, teardown on workspace changes, safe evidence links, signed storage requests without API credentials, text-only rendering of untrusted content, and no blind retry on side-effecting writes. The server remains the authority on sessions, permissions, entitlements and approval state.

## Verification results

| Check                                              | Result                                                                                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export install from its lockfile                   | Passed in a temporary copy with `pnpm install --frozen-lockfile --ignore-scripts`. The earlier offline attempt failed because the TanStack Query tarball was absent from the local store. |
| Export TypeScript                                  | Passed with `pnpm exec tsc --noEmit` in the temporary copy.                                                                                                                               |
| Export production bundle                           | Passed with `pnpm build` in the temporary copy. Vite transformed 2,273 modules on Node 24.13.0 and pnpm 10.34.9.                                                                          |
| OpenAPI drift                                      | Passed with `pnpm openapi:check` at the repository root.                                                                                                                                  |
| Original export integrity                          | Passed. All 39 original files matched the isolated build inputs by SHA-256.                                                                                                               |
| Documentation and repository scope                 | Passed Prettier, workspace scope and whitespace checks. Verified 14 child route records and 13 local links.                                                                               |
| Live browser integration and backend release suite | Unexecuted. Analysis used source/contract evidence and standalone compilation. No browser-to-backend flow or full backend release gate was rerun.                                         |

To reproduce the source checks from PowerShell, make a temporary copy and run the lockfile install, TypeScript and production build there. Run the schema drift and docs checks from the repository root.

```powershell
$exportCheck = Join-Path $env:TEMP ("nexora-design-review-" + [guid]::NewGuid().ToString("N"))
Copy-Item -LiteralPath design-reference -Destination $exportCheck -Recurse
pnpm --dir $exportCheck install --frozen-lockfile --ignore-scripts
pnpm --dir $exportCheck exec tsc --noEmit
pnpm --dir $exportCheck build
pnpm openapi:check
pnpm exec prettier --check docs/frontend/figma-design-inventory.md docs/frontend/feature-api-mapping.md docs/development/phase-22.0.md
git diff --check
```
