# Phase 18 — Tenant billing and entitlements

## What shipped

- Configurable FREE, PRO and ENTERPRISE plans with independent feature flags and six usage limits. Current tenant authorization remains mandatory for billing routes and existing workspace operations.
- Tenant billing accounts, Stripe test checkout and customer portal, deterministic local simulation, signed webhook admission, replay-safe reconciliation, payment grace, tenant invoice metadata and usage summaries.
- Atomic quota admission for new or reactivated members, project creation and restore, uploads, integration connections and agent starts, including approved intelligence mitigations. Project planning and agent project tools use the same project writer.
- Paid RAG generation, planning and embeddings reserve quota and estimated cost before contacting a provider. Successful calls settle in the existing AI ledger. Failed calls with uncertain usage retain their reservation for the applicable billing and AI budget windows.
- Audited transitions and preference-aware in-app billing notifications for current workspace owners and admins.

## Configuration and local simulation

1. Start the normal development stack and deploy the Prisma migrations. Set `BILLING_PROVIDER=local` on the API and worker in development. Use `disabled` to keep billing management offline while still enforcing the Free plan and any persisted subscription eligibility.
2. Authenticate as a tenant owner or admin. Send `POST /v1/billing/checkout` with `{"plan":"PRO"}`. The returned local session ID identifies the pending checkout.
3. Send `POST /v1/billing/simulate` with `{"action":"ACTIVATE","checkoutId":"<session-id>"}`. Read `GET /v1/billing/subscription` and `GET /v1/billing/usage`.
4. Use `CHANGE_PLAN` with `plan`, `PAYMENT_FAILED`, `PAYMENT_RECOVERED`, `RENEW`, `SCHEDULE_CANCEL` or `CANCEL` to exercise the lifecycle. Local simulation produces no invoices. `BILLING_GRACE_HOURS` can be set to zero to exercise immediate expiry.

Define `BILLING_PLANS` as a JSON object keyed by `FREE`, `PRO` and `ENTERPRISE`. Each plan accepts `members`, `projects`, `documentBytes`, `aiTokens`, `agentRuns`, `integrations` and a `features` array containing any of `AI`, `AGENTS`, `INTEGRATIONS` and `DOCUMENTS`. Limits are non-negative safe integers. Free must allow at least one member for the initial owner. Omitting the variable uses bundled limits and enables existing features on each tier. Keep the configuration consistent across API and worker replicas.

## Stripe test mode

1. In a Stripe sandbox, configure two single-item, quantity-one recurring Prices and enable plan changes and cancellation in the Customer Portal. Use automatic collection. Set `BILLING_PROVIDER=stripe`, `STRIPE_TEST_SECRET_KEY`, `STRIPE_PRO_PRICE_ID`, `STRIPE_ENTERPRISE_PRICE_ID`, and an operator-controlled `BILLING_RETURN_URL`. The adapter pins Stripe API version `2024-06-20` for outbound requests.
2. Forward Stripe snapshot events to `POST /v1/billing/webhooks/stripe`. For local forwarding, run `stripe listen --forward-to http://localhost:3000/v1/billing/webhooks/stripe`. Set `STRIPE_WEBHOOK_SECRET` to the matching endpoint or Stripe CLI signing secret. Follow Stripe's endpoint setup for the event types below. [Stripe webhook setup](https://docs.stripe.com/webhooks)
3. Subscribe to `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed` and `checkout.session.completed`. The receiver also supports the asynchronous checkout success and failure event types.
4. Create Checkout through Nexora, complete it in Stripe's hosted sandbox page, and check subscription status after the job runs. Use the portal to switch plans, schedule cancellation or update test payment details. [Stripe Customer Portal setup](https://docs.stripe.com/customer-management/configure-portal)

The Stripe adapter rejects live-mode events, live keys and production use. Local simulation is available only in development and test. A provider switch does not migrate an existing account. Use separate development data or a dedicated tenant for each provider.

## Quotas, downgrade and recovery

| Metric         | Accounting                                                                                                                                                                                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Members        | Non-removed workspace memberships, including the owner.                                                                                                                                                                                                                                               |
| Projects       | Projects with no deletion timestamp. The archive operation frees capacity. Restoring requires capacity.                                                                                                                                                                                               |
| Document bytes | Declared bytes reserved when the URL is issued. S3 signs the exact Content-Length and confirmation verifies object size. Retained uploads, including soft-deleted confirmed documents, count toward the limit. Expired unconfirmed Phase 18 uploads release capacity after idempotent object cleanup. |
| AI tokens      | Existing ledger plus unsettled reservations since the start of the UTC calendar month. The separate AI cost and token budget still applies on its existing reset cycle. Configure `AI_MODEL_RATES` for each paid model.                                                                               |
| Agent runs     | Persisted runs created within the UTC calendar month. Failed and cancelled runs already consumed a slot.                                                                                                                                                                                              |
| Integrations   | Connections in any state except disconnected.                                                                                                                                                                                                                                                         |

Scopes and quota checks use current database state. A downgrade preserves data. Over-limit workspaces can still read permitted data and perform applicable cleanup, but capacity-increasing writes are denied. Feature-gated work pauses when its feature is removed. A failed renewal grants only the last eligible plan during grace. Free limits apply after grace or loss of eligibility, even if the notification job is delayed.

A valid Stripe event is acknowledged after persisting its receipt and job. Each job retrieves the canonical subscription for the stored customer, so out-of-order snapshot events cannot overwrite a newer plan. An hourly worker sweep catches missed webhook deliveries. Provider failures leave the previous snapshot in place until it expires or reconciliation succeeds. The job runner uses bounded retries and the existing DLQ. Administrators can inspect job state and use controlled retry through `/v1/jobs`. After an extended ambiguous customer-creation failure, verify the uniquely matching Stripe test customer and its ownership before an operator repairs the account mapping. Confirm tenant and customer IDs and investigate multiple active subscriptions or unsupported prices before retrying. [Background jobs runbook](../runbooks/background-jobs.md)

## Files and contracts

- New billing controller, DTOs, service and replaceable providers in `apps/api/src/modules/billing`. Swagger exposes the seven management and read routes and signed webhook contract. [API reference](../api/README.md#workspace-billing)
- Shared quota and AI metering in `packages/database`. Plan configuration is in `packages/config`. Existing projects, memberships, documents, integrations, planning, agents, search, AI, notifications and job paths enforce or expose these rules.
- Additive migration `20261207010000_phase18_billing` creates billing accounts, Stripe receipt and AI reservation tables, adds billing and notification enums, tracks released upload reservations and indexes monthly agent counts. The SQL-managed pgvector index is retained.
- Version 1 `billing.subscription_changed`, `billing.payment_failed` and `billing.grace_expired` events use the existing envelope and transactional outbox on `billing-events`. Notifications use `BILLING_UPDATE` and remain scoped to current billing admins. Job kinds are `BILLING_RECONCILE`, `BILLING_GRACE_EXPIRE` and `DOCUMENT_UPLOAD_EXPIRE`.
- Added `tests/unit/billing.spec.ts` and `tests/e2e/billing.e2e-spec.ts`, and updated the existing tests for changed service dependencies.

## Verification

Run from the repository root with `DATABASE_URL` and `TEST_DATABASE_URL` pointing to an isolated database. Use `RUN_LIVE_INFRA_TESTS=true` for the integration suite with the local infrastructure up.

```powershell
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm prisma:migrate:status
pnpm lint
pnpm -r --workspace-concurrency=1 --if-present build
pnpm -r --workspace-concurrency=1 --if-present typecheck
pnpm test:unit --runInBand
pnpm test:integration --runInBand
pnpm test:e2e --runInBand
```

| Check                           | Result                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Prisma validate and generate    | Passed.                                                                                                      |
| Migration deployment and status | Passed on the isolated Phase 14 audit database. All 12 migrations applied.                                   |
| Workspace build and typecheck   | Passed.                                                                                                      |
| Lint                            | Passed after fixing explicit URL query serialization and the test request type guard.                        |
| Unit                            | 177 passed across 26 suites.                                                                                 |
| Live infrastructure integration | 5 passed across 2 suites with local PostgreSQL, Redis and Kafka.                                             |
| End to end                      | 216 passed across 18 suites. All 5 billing cases also passed in a targeted rerun after the lint corrections. |
| Git diff whitespace check       | Passed.                                                                                                      |

An initial full E2E run failed three RAG cases after dropping the configured fallback for a local provider. The fallback was restored for local provider failures. Paid calls with uncertain outcomes keep their reservations and avoid automatic retry. The full E2E rerun passed.

The Stripe adapter was exercised in E2E with mocked Stripe HTTP responses and the real webhook signature and PostgreSQL paths. External Stripe sandbox portal and checkout, S3 network transfers, paid AI calls and production load remain unexecuted. Existing historical retained document bytes require the operator's storage retention process. External meeting AI providers remain subject to the Phase 14 provider limitations.

### File inventory

| Area                            | Phase 18 files                                                                                                                                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Billing API                     | New files in `apps/api/src/modules/billing/`: `billing-provider.ts`, `stripe-billing.provider.ts`, `local-billing.provider.ts`, `billing.controller.ts`, `billing.dto.ts`, `billing.service.ts`, `billing.module.ts`.                                                                         |
| Shared accounting and contracts | New `packages/database/src/entitlement.service.ts` and `ai-meter.service.ts`. Updated the database module, exports and background jobs service, config module and environment schema, plus the event and notification contracts.                                                              |
| Resource entry points           | Updated `projects.service.ts`, `memberships.service.ts`, `documents.service.ts`, `integrations.service.ts`, `agent-executor.service.ts`, `agents.module.ts`, `workspace-mutation-tools.ts`, `planning.service.ts` and `workspace-intelligence.service.ts` in their corresponding API modules. |
| Providers and AI                | Updated the API AI usage, RAG, project risk, plan generation and duplicate detection services. Updated the search module, embedding interface, OpenAI embedding and PostgreSQL search providers, the OpenAI LLM provider and the S3 storage interface and implementation.                     |
| Async and visibility            | Updated the API jobs module, service and controller, notification service and visibility filter, digest service, scheduled worker service and meeting consumer.                                                                                                                               |
| Schema and documentation        | Updated `prisma/schema.prisma`, `.env.example`, root README, API module README, API guide and system overview. Added the Phase 18 migration and this phase record.                                                                                                                            |
| Tests                           | Added billing unit and E2E suites. Updated the unit storage, agent policy and planner suites and the durable jobs E2E fixture.                                                                                                                                                                |
