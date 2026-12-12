# Phase 26 — Copilot, project intelligence and Agent Command Center

## Implementation

- Copilot uses the authorized RAG endpoint and displays grounded responses with evidence excerpts and source links. Recent questions stay in memory per signed-in workspace and project, and the last three bounded questions provide context for follow-ups. Dismissing the drawer cancels an outstanding browser request. The existing RAG endpoint returns a complete JSON response.
- Projects show risk analysis and recommendations, health history, detected blockers and delays, duplicate evidence, and downstream impact. Authorized reviewers can acknowledge, dismiss, confirm duplicates, or resolve findings with feedback. Copilot can draft mitigation ideas from authorized project evidence. Proposed priority, deadline and assignment changes enter the existing approval workflow. Project planning reuses the Phase 24 brief and versioned plan flow.
- The Command Center submits queued runs, renders the backend execution status, and shows the full run detail with tool parameters, results, status and timestamps. Active runs can be cancelled. Authorized auditors can see matching recent audit events.
- The approval inbox shows the exact stored parameters, risk, linked run, project and expiration before decisions. The browser re-reads the approval before mutating, and the backend remains responsible for input verification, expiry, authorization, policy and execution. Deferred approvals resume through the job queue. Standalone approvals expose manual execution only when the server identifies that execution mode.
- AI usage, model consumption, tenant cost and token limits, reset time and hard-limit controls use the existing metered operations.

## Contracts and security

- Added optional `previousQuestions` to the RAG request, capped at three questions of 500 characters each. Citation metadata can include an authorized project ID for navigation. Source selection filters domain permissions, soft-deleted parents, live document state and same-project task relationships before prompt construction. Prior user questions and retrieved content are treated as untrusted text.
- Approval detail can include the run project and execution mode. Mitigation input explicitly describes a nullable assignee UUID in OpenAPI. Insight review and proposal enforce the same evidence permissions used by intelligence reads.
- No migrations, added external dependencies, new infrastructure or realtime protocol changes. Existing workspace-scoped invalidation is supplemented with foreground polling. Run detail stops polling once terminal. The inbox and run list refresh while visible. Project intelligence refreshes more frequently when its revision is stale.

## Files

- Typed browser operations in `apps/web/src/client/ai-api.ts` and the existing runtime. UI changes in the Copilot drawer, project risks, `Intelligence.tsx`, Agent Command Center and AI usage settings. Playwright workflow tests in `apps/web/tests/phase-26.spec.ts`.
- Backend changes in the existing AI context and RAG services, agent approval detail, workspace intelligence controller, shared contracts and generated OpenAPI/client schemas. RAG regression coverage in `tests/e2e/ai-rag-risk.e2e-spec.ts`.
- Updated the frontend API integration guide, feature-to-API mapping, architecture overview and README.

## Run locally

Start Docker Compose and configure a dedicated local database. Set `DATABASE_URL` and `TEST_DATABASE_URL` for tests, and configure `REDIS_URL`, `KAFKA_BROKERS` and the browser API and realtime origins. For explicit local development, the existing `LLM_PROVIDER=local` setting enables deterministic test providers. Launch `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:realtime` and `pnpm dev:web` in separate terminals. Existing production provider and AI metering settings apply.

```powershell
pnpm prisma:migrate:deploy
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
pnpm test:e2e --runInBand --runTestsByPath tests/e2e/ai-rag-risk.e2e-spec.ts tests/e2e/workspace-intelligence.e2e-spec.ts tests/e2e/agents-execution.e2e-spec.ts tests/e2e/agent-approvals-security.e2e-spec.ts tests/e2e/project-planning.e2e-spec.ts
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm test:web --grep-invert "Figma screenshot parity" --workers=1
```

## Verification

| Check                                              | Result                                                                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace lint, typecheck, build and OpenAPI drift | Passed. The final browser typecheck also passed after the Copilot mitigation shortcut was added.                                                                             |
| Prisma migration deploy                            | Passed. All 16 existing migrations applied to a fresh isolated PostgreSQL database.                                                                                          |
| Focused unit suites                                | Passed all 33 tests across RAG, risk analysis, impact calculation and agent approval policy.                                                                                 |
| Docker backend E2E                                 | Passed all 63 tests across RAG, proactive intelligence, agent execution, approval security and project planning.                                                             |
| Browser functional regression                      | Passed all 14 tests, including the Phase 26 Copilot, tool approval, expiry and insight workflows. All four Phase 26 tests passed again after adding the mitigation shortcut. |
| Figma screenshot parity                            | Passed both reference viewports, with 35 screen states compared at each viewport.                                                                                            |

## Remaining limits

- The existing RAG contract returns complete responses. Streaming and persisted conversation histories are unavailable.
- The audit endpoint returns a time-bounded recent slice. The Command Center matches run and tool records within that slice. Integration evidence without a supported route remains previewable.
- Live paid-provider output was unexecuted. Docker backend verification uses the repository's deterministic test providers. Browser contract tests intercept HTTP responses and cover interaction and request wiring.

**Verdict — READY for local Phase 26 integration and QA.** Deployment with paid AI providers requires the existing credentials, metering configuration and a credentialed smoke run.
