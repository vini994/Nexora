# NEXORA current state

**Snapshot:** 13 December 2026 (IST). Phase 28.2 is the latest implemented checkpoint. [Full handover](NEXORA_HANDOVER.md) · [Deployment checklist](DEPLOYMENT_CHECKLIST.md) · [Release decisions](../development/full-stack-release-report.md)

| Decision                | Status                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Local application       | **NOT READY.** Targeted workflows pass, but exhaustive live coverage, reconnect/recovery and audit-history pagination remain open. |
| Phase 29 infrastructure | **NOT READY.** Local acceptance remains the entry gate.                                                                            |
| Production launch       | **NOT READY.** Local gates, external acceptance and SMTP scope/implementation are unresolved.                                      |

## Verified achievements

- Phase 28.1 post-fix gate passed **18/18** in one invocation, including **190 unit**, **7 live infrastructure** and **236 backend E2E** tests, empty/populated migration rehearsals and Kafka/worker recovery.
- Hybrid search at **104,480 objects, eight clients** recorded p95 of **671.35, 495.76 and 524.87 ms**. All **3,600** requests succeeded and 24 rank-one probes passed per run.
- Primary product launch, historical **19 browser workflows** and Figma parity for **35 states at two viewports** passed. Phase 28.1 separately verified cross-browser Kanban rollback, collaboration and private signed file transfers.
- Phase 28.2 passed **30 targeted unit tests**, **12 browser contract workflows**, and two live runs for email verification, password recovery, session revocation and missing Google credentials. It also requires configured OpenAI embeddings in staging/production, keeping local deterministic behavior.

## Remaining blockers

- Complete targeted live browser controls and prove reconnect/resync under interruption and access revocation. Existing realtime implementation and prior verified workflows remain intact.
- Add tenant-scoped audit history pagination. `GET /v1/audit-logs` currently accepts a bounded limit with no continuation.
- SMTP adapter is unavailable by implementation. Live SMTP delivery verification was deferred, while implementation or an explicit Resend-only scope decision remains open.
- External AI, GitHub, Google Calendar, Stripe sandbox and hosted storage checks are temporarily DEFERRED and still production gates. Resend sandbox verification is separately blocked on sender/key availability and is outside that approval.

## Git handoff

- Remote `https://github.com/vini994/Nexora.git`; HEAD **`d98615501c09522db1a5f635e4d99d208b481124`**. Commit subject `completed frontend and connect with backend`. Older commits `e0eeb35` and `186af55` capture bulk backend work.
- Before this documentation task, the tree contained **23 modified tracked paths and 17 untracked paths**. Phase 28.x implementation and evidence are in those changes. They include Kafka startup retries, local structured planning, plan UI controls, OAuth initialization, signed upload remediation, deployed embedding validation, live test harnesses and release documents. The three handover files are additional untracked paths until the owner chooses to commit them.
- Use `git status --short` and `git diff --stat` in the receiving workspace. Keep the working tree intact or transfer reviewed tracked **and** untracked project files. A bare clone of HEAD is insufficient. Do not transfer `.env` files, DB dumps, signed URLs, raw traces or logs containing sensitive data. Do not reset, clean, commit or push automatically.

## Next five tasks

1. Implement backward-compatible tenant-scoped audit cursor pagination and live browsing verification. Start with `apps/api/src/modules/audit/{audit.controller,audit.service}.ts`, `apps/web/src/client/admin-api.ts` and `apps/web/src/features/Admin.tsx`. Preserve response compatibility and audit permissions. Regenerate the OpenAPI client and test cross-tenant cursors and page boundaries.
2. Exercise a live two-user disconnect/reconnect and resync matrix against the Compose-style Kafka topology, including revocation and missed events.
3. Close remaining local control gaps listed in the release matrix. Run affected suites and one fresh cumulative gate after the changes.
4. Prepare provider sandbox resources and settle SMTP versus Resend scope. Use the [exact checklist](../development/phase-28.1-provider-checklist.md); retain each missing production gate.
5. Once the local decision is READY and the owner authorizes it, build Phase 29 infrastructure, test staging and deployment/rollback, and preserve Phase 30 as a separate hosted and portfolio release.
