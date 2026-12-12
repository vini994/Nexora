# Phase 23 — Authentication, onboarding and workspace dashboards

The live frontend uses the existing identity, tenant, session and dashboard contracts. The application retains the imported Figma shell, task tables, summary cards and responsive styles. Recovery, verification and onboarding use the existing auth-card and form components. The explicit design demo retains its isolated fixtures for visual review.

## Implemented

- Registration and login use the typed auth client. Recovery supports requesting and consuming a one-time code. Email verification uses the signed-in user's email and reloads the session after verification. Session listing, revocation, refresh and logout use the existing session endpoints.
- Users with no active workspace enter onboarding. Users can create a workspace, accept an invitation for their signed-in email, or open an existing membership. Workspace creation and invitation acceptance are followed by the existing session-bound tenant switch. If activation fails after creation or acceptance succeeds, the retry targets activation alone.
- Workspace admins with `membership.manage` can send workspace invitations from Members. Navigation uses permission hints, and the server remains responsible for authorization. Scope changes clear queries and replace the workspace connection. The typed client rejects obsolete workspace responses.
- Workspace overview reads project progress, per-project risk scores, task counts, meeting and activity previews, and pending approvals from the dashboard API. My Work reads assigned tasks, deadlines, meetings, unread mentions and notifications from the authorized personal dashboard. Preview counts are labeled as such. Workspace-wide health and high-risk task totals lack equivalent contracts. The live UI shows completed-task totals and the high-risk **project preview** instead.
- Identity forms reuse the existing loading, error and input controls. Recovery keeps the backend's generic account-enumeration response. Emails contain codes to paste into the UI. Codes remain out of URL parameters and persistent browser storage.

## Files and contracts

Changed the app router and shell, added `apps/web/src/app/Identity.tsx`, and extended the shared browser client and frontend models. Updated `Admin.tsx`, `Dashboard.tsx` and `Projects.tsx` and added `apps/web/tests/phase-23.spec.ts`. Documentation changes cover this record, the feature mapping, README and API integration guide. Zero migrations, backend source changes, or REST/event contract changes.

## Run locally

Copy `apps/web/.env.example` to `apps/web/.env.local`, start the existing backend processes, and include the frontend origin in the API and realtime CORS allowlist. Stop any demo server using port 5173 before starting live mode. Open the frontend at [http://localhost:5173](http://localhost:5173).

```powershell
pnpm install --frozen-lockfile
pnpm dev:web
```

Use a verified sender with `IDENTITY_EMAIL_API_KEY` and `IDENTITY_EMAIL_FROM` to receive codes in an actual mailbox. The existing in-memory identity mail provider supports development and automated tests. Never expose provider credentials through Vite environment variables.

```powershell
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
pnpm test:web --grep-invert "Figma screenshot parity"
```

On Windows with Edge installed, set `$env:PLAYWRIGHT_CHANNEL = 'msedge'` before running the browser suite. With dedicated test infrastructure, set `TEST_DATABASE_URL` to a disposable migrated database and run the existing auth, dashboard and governance E2E suites.

```powershell
pnpm test:e2e --runInBand --runTestsByPath tests/e2e/auth-rbac.e2e-spec.ts tests/e2e/dashboards-contracts.e2e-spec.ts tests/e2e/security-governance.e2e-spec.ts
```

## Verification

| Check                                                                    | Result                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace lint, typecheck, build and OpenAPI drift                       | Passed. Vite reported its existing main-chunk size warning, with approximately 1.02 MB minified JavaScript.                                                                                                                                                     |
| Figma reference and production fixture scan                              | Passed. All 39 reference files matched the isolated snapshot, and the production JavaScript excluded the demo fixture markers.                                                                                                                                  |
| Playwright browser workflows                                             | Passed 6 tests. Covered the existing demo routes and mobile behavior alongside protected deep links, logout, registration, email verification, recovery, workspace creation, invitation, tenant switching, dashboard data, session expiry and tenant isolation. |
| Targeted browser rerun                                                   | Passed 3 identity and dashboard tests after adding personal deadline and mention rendering. The browser tests intercept HTTP requests with typed API fixtures.                                                                                                  |
| API client unit tests                                                    | Passed 2 tests, including refresh coalescing and rejection of late responses from the previous workspace.                                                                                                                                                       |
| Live backend E2E, email delivery and end-to-end Socket.IO authentication | Unexecuted. The Docker engine was unavailable, no disposable `TEST_DATABASE_URL` was configured, and browser tests used intercepted responses.                                                                                                                  |
| Screenshot comparison                                                    | Not rerun. Existing demo route and interaction checks passed.                                                                                                                                                                                                   |
