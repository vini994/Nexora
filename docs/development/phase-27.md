# Phase 27 — Workspace administration and billing

## Completed workflows

| Area                             | Live application behavior                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account and security             | Edit the display name and avatar URL. Open verification, password recovery and session management. Revoke other active sessions.                                                                                          |
| Workspace and members            | Read workspace details, rename a workspace, invite members, search the membership list, update supported roles, and confirm member removal.                                                                               |
| External integrations            | Connect and reconnect GitHub or Google Calendar through an organization-approved OAuth app. Review connection status and last successful sync, request sync, and confirm disconnect.                                      |
| Notifications                    | Read the workspace inbox and authoritative unread count. Filter unread items, paginate, mark one or all read, and update delivery, mute, timezone and digest preferences.                                                 |
| Scheduled reports and automation | Preview the daily digest and a weekly project health report. Create, pause, enable and delete declarative rules. The existing scheduler and worker handle dispatch.                                                       |
| Audit and data governance        | Search the latest authorized audit records. Manage deleted-document retention, download pages of supported collections and confirm deletion using the workspace slug and current password.                                |
| Billing and AI                   | Review configured plans, effective entitlements, quota consumption, subscription dates and invoice metadata. Open Stripe sandbox Checkout or the customer portal. AI budgets and usage continue to use Phase 26 metering. |

## Code and contracts

- Browser changes are in `apps/web/src/client/admin-api.ts`, the typed runtime adapters, existing shell and settings routes, `Connections.tsx`, and `WorkspaceAdmin.tsx`. The Playwright coverage is in `apps/web/tests/phase-27.spec.ts`.
- Added `PATCH /v1/tenants/current` with `{name}` under `tenant.manage`. The update records `tenant.renamed` in the same transaction. Added `PATCH /v1/notifications/automation-rules/{id}` with `{enabled}` under OWNER/ADMIN policy. The update and delete predicates include the tenant.
- `PATCH /v1/users/me` accepts a nullable `avatarUrl` to clear it. Automation inputs validate supported triggers, actions and object-shaped conditions. OpenAPI documents the nullable retention field and the new write operations. The wire schema and client were regenerated.
- Provider changes are in `packages/integrations/src/providers` and `packages/integrations/src/email`. Deterministic OAuth is test-only. Resend backs external identity and notification email through the existing provider registry. Existing SMTP configuration now returns an explicit unavailable error until a transport is configured.
- Updated the frontend guide, feature mapping, architecture overview, README and environment template. Phase 27 required no database migration or realtime contract version change.

## Security and scope

- Server guards and entitlements protect tenant data and writes. The OAuth callback checks the pending user, tenant, provider and state, strips query parameters and relies on the API for one-time state validation and code exchange.
- Billing and OAuth redirects use expected HTTPS provider origins. A checkout return refreshes server data. Entitlements derive from the reconciled subscription.
- Realtime creation hints and reconnects revalidate the inbox and unread count. A read mutation refreshes the current session immediately. Other sessions reconcile read-state changes through foreground polling.
- Export and deletion are owner-only. The confirmation password stays out of query and mutation caches. Report previews render plain text. Audit reads display the bounded recent slice and exclude raw metadata.

## Local run and verification

Start PostgreSQL, Redis and Kafka with Docker Compose. Set up a dedicated local test database and configure the API and browser origins as described in the README. Run `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:realtime` and `pnpm dev:web` in separate terminals. Configure external providers using the [Phase 27 provider setup](phase-27-provider-setup.md).

```powershell
pnpm prisma:migrate:deploy
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
pnpm test:unit --runInBand
$env:RUN_LIVE_INFRA_TESTS = 'true'
pnpm test:integration --runInBand
pnpm test:e2e --runInBand
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm test:web --output=test-results/phase27 --workers=1
```

Set `NEXORA_REFERENCE_URL` to the isolated Figma preview for screenshot comparisons. See [Phase 22.1](phase-22.1.md) for the reference preview commands.

## Verification results

| Check                                                                 | Result                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL migration deploy                                           | Passed. All 16 existing migrations applied in an isolated local database.                                                                                                                                                                                                                                                                             |
| Workspace lint, typecheck, build and OpenAPI drift                    | Passed. The focused API build and OpenAPI drift check also passed after the final DTO change.                                                                                                                                                                                                                                                         |
| Unit                                                                  | Passed all 186 tests across 28 suites.                                                                                                                                                                                                                                                                                                                |
| Live infrastructure integration                                       | Passed all 7 on rerun. The initial run passed 5 and reported Kafka topic creation and partition metadata failures.                                                                                                                                                                                                                                    |
| Backend E2E                                                           | The cumulative run passed 224 of 226 executed tests and reported one suite compilation failure. The corrected auth fixture and document transaction recovery passed all 29 tests. The recurring-jobs fixture was updated to match the worker constructor and passed all 10 tests. Across the cumulative run and targeted reruns all 20 suites passed. |
| Browser functional                                                    | Passed all 19 functional tests. All five Phase 27 tests passed again after applying the reference styles to live settings.                                                                                                                                                                                                                            |
| Figma screenshot parity                                               | Passed at 1440 x 1000 and 390 x 844 after correcting preview text encoding. Each viewport compared 35 screen states.                                                                                                                                                                                                                                  |
| GitHub, Google Calendar, Stripe sandbox and Resend credentialed smoke | Unexecuted. Provider accounts and secrets were unavailable to this session.                                                                                                                                                                                                                                                                           |

## Limits

- Audit search covers the latest 100 entries. Billing history shows invoice metadata from the provider. Workspace exports cover the supported collections and are bounded per request.
- Automation uses server-supported events, recipient actions and declarative conditions. The prototype's channel-only actions and generic document notification mute have no backend equivalents.
- OAuth authorization and checkout browser tests use intercepted provider responses. External provider credentialed smoke testing is a separate deployment gate.

**Verdict. READY for local Phase 27 integration.** External rollout requires credentialed OAuth, email and Stripe sandbox smoke tests.
