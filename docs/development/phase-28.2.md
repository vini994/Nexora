# Phase 28.2 local and provider acceptance

See the [release decisions](full-stack-release-report.md) and [Phase 29–30 provider checklist](phase-28.1-provider-checklist.md). The project owner temporarily deferred credential-dependent checks for external AI, GitHub, Google Calendar, Stripe sandbox, SMTP and hosted object storage. SMTP implementation remains missing. Resend has no approved deferral. The local test transports do not count as external acceptance.

## Changes

- Staging and production require `EMBEDDING_PROVIDER=openai` and `EMBEDDING_API_KEY`. This closes a startup configuration gap that allowed a deployed service to silently produce deterministic vectors. Development and test keep the existing credential-free behavior, including the benchmark configuration.
- The live browser harness adds `--acceptance` for email verification, password recovery with code reuse denial and prior session revocation, and Google Calendar's missing-credential state. The test runner retrieves generated codes through private IPC and only for synthetic local identities. No test route or extra API privilege is exposed.
- The provider checklist and release matrix distinguish the deferral from unfinished local checks. No database migration, OpenAPI change, event contract change or visual redesign was introduced.

## Evidence

| Check                                                                                                                | Result                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Config build, configuration and notification unit tests                                                              | Passed, 22 unit tests.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Governance scanner and Stripe validation tests                                                                       | Passed, 8 unit tests.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Browser contracts for sessions, password recovery, AI approvals, provider callback, notifications and administration | Passed, 12 workflows with controlled HTTP fixtures.                                                                                                                                                                                                                                                                                                                                                                                    |
| Live identity and Google Calendar error flow                                                                         | Passed twice on live isolated services. The first pass used pre-provisioned topics. The second passed on a fresh broker using the Docker Compose internal and external listener topology. Verified real memory-mail delivery, database and reload state, prior-session revocation, code reuse denial, new-password login and missing OAuth credentials. Two earlier single-listener attempts failed with `UNKNOWN_TOPIC_OR_PARTITION`. |
| Cumulative gate, search benchmark, screenshot comparison and signed storage workflow                                 | Phase 28.1 and Phase 28 evidence retained. No change to local provider behavior, search retrieval or visual design.                                                                                                                                                                                                                                                                                                                    |

The configuration change is scoped to deployed environments. Phase 28.1 covered the unchanged local configuration in one uninterrupted 18-check invocation. Authenticated Figma variants, exhaustive live control-level coverage, and some error and reconnect states remain open. Existing Copilot conversation persistence, audit history pagination, SMTP and outbound tool transport limits are tracked in the [matrix](phase-28-matrix.md).

## Reproduce

```powershell
pnpm --filter @nexora/config build
pnpm test:unit --runInBand --runTestsByPath tests/unit/config.spec.ts tests/unit/notifications-automation-email.spec.ts tests/unit/security-governance.spec.ts tests/unit/billing.spec.ts
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm --filter @nexora/web exec playwright test phase-23.spec.ts phase-26.spec.ts phase-27.spec.ts live-session.spec.ts --workers=1
# Set DATABASE_URL to a separate migrated local nexora_release_phase28_demo_* database.
node apps/web/tests/phase-28-live.mjs --acceptance
```

Use the separate loopback Kafka and Redis ports documented in [Phase 28.1](phase-28.1.md).
