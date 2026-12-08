# Phase 19 — Enterprise security, privacy and governance

## Audit and scope

Phase 19 rechecked the Phase 14 relationship audit and reviewed the Phase 18 schema, migrations, HTTP and realtime guards, project authorization, search, Redis, background leases, object storage, integrations, AI retrieval and approvals. The review found a project-level document-list information leak, unverified email-based direct memberships, missing session revocation, replayable OAuth state and a mutable upload between processing and download. See the [threat model](../architecture/threat-model.md) for trust boundaries, findings, severity, mitigations and residual risks.

| Surface                       | Implemented controls and verification scope                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                      | Opaque rotating refresh credentials with digest-only storage, per-user serialized changes, family revocation on reuse, current session checks in HTTP and realtime, own-session listing and revocation, one-time password reset, email verification and invitations. A reset revokes all current sessions.                                                  |
| Tenant and project boundaries | Critical same-tenant DB constraints, same-project task-parent constraint, scoped cursors and document-list authorization. Existing project and tenant checks remain enforced in search, worker reads, realtime rooms and agent policy. PostgreSQL RLS was evaluated and deferred.                                                                           |
| Browser and edge              | Exact CORS origins, strict refresh Origin check, secure cookies in staging/production, Helmet, JSON and form limits, Redis-backed distributed admission and limits on identity endpoints.                                                                                                                                                                   |
| Documents                     | Conditional signed PUT, exact byte count, configured size cap, MIME signature or UTF-8 checks, ClamAV hook, 100 KB extraction bound for supported text formats, quarantine and attachment-only short-lived download. PDF, DOCX and image uploads receive binary-type checks and scanning, with no document text extraction for these formats in this phase. |
| OAuth and outbound requests   | Initiator-bound one-time state, exact redirect binding, configured redirects outside local environments, pinned HTTPS provider endpoints and blocked redirects, versioned AES-GCM, re-encryption and local credential erasure on disconnect. The remote revoke attempt is bounded and audited.                                                              |
| AI and agents                 | Structured authorized evidence treated as untrusted quotations, targeted secret redaction, tool input validation at dispatch, policy revalidation at effect time, step and elapsed execution bounds, cancellation and existing approval expiry and exact-input checks.                                                                                      |
| Governance                    | Owner-only paginated export of supported data collections, configurable soft-deleted document retention, reauthenticated workspace deletion with logged confirmation, suspension and leased cleanup, audit redaction and a database trigger protecting historical edits.                                                                                    |

## Operator setup

- Use exact browser origins in `CORS_ORIGIN`, trusted HTTPS termination and a reachable private `REDIS_URL` in staging and production. The browser frontend and API must share the same site for the strict refresh cookie. Bearer clients continue to use the access JWT for regular endpoints. Existing sessionless access JWTs require a new login in staging and production.
- Set `IDENTITY_EMAIL_API_KEY` and `IDENTITY_EMAIL_FROM` for the fixed Resend HTTPS identity mail endpoint. Use a verified sender. Development and test can inspect the in-memory email provider. Raw codes appear only in the delivery message. The scheduler prunes expired challenges and sessions in bounded batches. Reset always returns a generic acceptance response, and issuance is rate limited per address and IP. Delivery is attempted within the request and does not automatically retry ambiguous submissions. [Resend email API](https://resend.com/docs/api-reference/emails/send-email)
- Configure a private, maintained ClamAV daemon using `MALWARE_SCANNER_HOST` and `MALWARE_SCANNER_PORT`. Staging and production do not release unscanned files. Before releasing legacy files, let old upload URLs expire and re-confirm each file under its authorized project. Apply a matching S3 bucket policy, private ACLs and lifecycle cleanup. [S3 conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html)
- Use `OAUTH_REDIRECT_URIS` and `RECORDING_ORIGINS` for exact allowlists. Use only operator-owned HTTPS recording origins. External audio fetch is disabled in the existing live transcription provider.
- Set a dedicated legacy `INTEGRATION_ENCRYPTION_KEY` for version 1 or load existing correct historical key material. Load the new key in `INTEGRATION_KEYRING` as a numeric version mapped to 64 hex characters. Deploy both keys across replicas, move `INTEGRATION_KEY_VERSION` to the new version, and call the rotation endpoint for each connected integration. Confirm successful sync before retiring the old key. If remote revocation is unconfirmed, use the provider dashboard to revoke access independently. Review shared Google grants before revocation because Google can revoke all scopes for the authorized project. [GitHub OAuth token revocation](https://docs.github.com/en/rest/apps/oauth-applications#delete-an-app-token) [Google OAuth token revocation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke)

## Governance operation and recovery

Owners can export projects, tasks, documents, comments, memberships and meetings as paged JSON. Export omits credentials, identity tokens and direct storage URLs. Document binaries use the standard authorized download endpoint. Export spans multiple queries and is not a point-in-time archive. Retention applies to soft-deleted documents and their indexed chunks. Other live records remain subject to their existing lifecycle.

Deletion requires the current owner, matching workspace slug and password. Resolve connected integrations and outstanding billing activity first. The API suspends access and queues deletion after the existing upload URL window. The job removes tracked document objects in bounded batches, then purges workspace rows. Shared user accounts and a minimal detached deletion audit event remain. A failed job leaves the tenant suspended. An operator should inspect the workspace deletion job or DLQ, repair the storage error and requeue the failed batch after verifying the workspace identity. External recordings, S3 object versions, exports already downloaded, logs, Kafka payload retention and backups have independent retention.

Security monitoring uses structured events and the tenant audit API. Monitor `auth.refresh_reuse`, password resets, delivery failures, scan failures, OAuth revocation failures, tenancy denials and failed governance jobs. Avoid adding request bodies or token material to collectors. Export audit logs to a separately controlled sink if independent tamper evidence is required.

## Files and contracts

- New identity controller and services under `apps/api/src/modules/auth`, governance module under `apps/api/src/modules/governance`, and Redis throttle adapter under `apps/api/src/security`.
- Updated existing auth guards, token service, realtime gateway, domain cursor filters, document service and storage adapter, integration credentials and provider requests, AI context and agent paths, audit and redaction, configuration and job scheduling. Added the worker document scan service.
- Additive migration `20261207020000_phase19_security` adds identity and OAuth state tables, document scan and workspace retention fields, composite constraints and audit update protection. SQL-managed FK constraints, indexes, and the audit trigger are intentionally maintained in SQL. The existing pgvector index is retained.
- The [API guide](../api/README.md#identity-security-and-workspace-governance) lists new HTTP contracts. `governance.deletion_requested` is a version 1 outbox event on `governance-events`. Worker jobs `WORKSPACE_DELETE` and `WORKSPACE_RETENTION` use the existing lease and DLQ flow.
- Tests include `security-governance.e2e-spec.ts`, `security-governance.spec.ts`, a real Redis distributed admission assertion in the infrastructure test and compatible updates to the existing document E2E suite.

## Verification commands

Point `DATABASE_URL` and `TEST_DATABASE_URL` at a disposable migrated PostgreSQL database. The live integration suite uses local Redis and Kafka with `RUN_LIVE_INFRA_TESTS=true`.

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

| Check                                        | Result                                                                                                                                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma validate, generate, deploy and status | Passed. The isolated database is at migration 13.                                                                                      |
| PostgreSQL catalog                           | All 22 new scoped foreign keys are validated. Audit immutability trigger is enabled. Existing HNSW index remains present.              |
| Workspace build and typecheck                | Passed.                                                                                                                                |
| Lint and Git diff whitespace check           | Passed.                                                                                                                                |
| Unit                                         | 182 passed across 27 suites.                                                                                                           |
| Live infrastructure integration              | 5 passed across 2 suites, including shared rate admission across two limiter instances in Redis.                                       |
| End to end                                   | 221 passed across 19 suites. A targeted rerun of security, integration and background job suites passed 33 tests after the last edits. |

Initial checks found a stale workspace declaration during the shared-helper move, a redaction expectation that rejected a safely retained field label, an E2E fixture that selected S3 instead of memory storage, and lint errors. The code and fixtures were corrected and the checks passed on rerun.

External production providers, real browser integration, ClamAV against a live deployment, S3 version deletion, independent external audit storage and production scale remain outside local verification. RLS and a comprehensive point-in-time workspace export remain deferred. These controls do not establish regulatory compliance.
