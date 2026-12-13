# Phase 28.1 release gate remediation

**Local release gate. PASSED, 18 of 18 in one invocation.** The [full-stack release report](full-stack-release-report.md) records the separate Phase 29 decision. The [requirement matrix](phase-28-matrix.md) tracks unresolved acceptance checks.

## Cumulative verification

Both Phase 28.1 `pnpm release:verify` invocations finished with exit code 0 on 13 December 2026 (IST). The final invocation ran after the signed-upload fix and independently passed all 18 checks. Each invocation used four separate disposable PostgreSQL databases, isolated Kafka 3.9 and Redis, the local LLM, and deterministic embeddings. The release runner and assertions kept their existing workload and thresholds.

| Checks                                                                                    | Result                      |
| ----------------------------------------------------------------------------------------- | --------------------------- |
| Prisma validation, generation, empty/populated rehearsal and regression migration         | 4 passed                    |
| Format, lint, build, typecheck and OpenAPI drift                                          | 5 passed                    |
| Unit, live infrastructure, and backend E2E and security                                   | 190, 7 and 236 tests passed |
| Benchmark migration, seed, authorization, performance, Kafka recovery and worker recovery | 6 passed                    |

The authorization matrix covered five roles, 30 allowed requests, 64 denied requests and eight empty searches for prohibited data. The broker interruption and killed-worker checks each retained a single committed effect. The replacement worker recovered in approximately 29.3 seconds. The Phase 28 connected launch, 19 functional browser workflows and Figma comparison of 35 states at two viewports remain prior passing evidence.

## Live browser verification

The operations scenario passed registration and onboarding, one-time invite transport and acceptance by a second user, project role assignment, tenant switching, a real version conflict during Kanban drag-and-drop, rollback, retry, Socket.IO delivery, and reload persistence. It also confirmed notification preference persistence, a local checkout session without a change to the effective plan, a denied billing route, and the missing GitHub credential error. The two browsers shared PostgreSQL, Redis, Kafka, API, worker and realtime services. Initial harness attempts failed during isolated broker startup or while using a settings route outside the tenant-switch test's scope. The passing run waited for the broker to start and switched through the project catalog.

The final operations run also passed automation creation, pause, re-enable and deletion, retention persistence, a tenant-scoped project JSON export with an audit record and a denied member route, and AI budget persistence after reload. The harness reported eight passing stages in one run.

The Phase 25 harness passed three additional stages using a private RustFS 1.0.0-alpha.82 bucket, real signed browser transfers, PostgreSQL, Redis, Kafka, the worker and Socket.IO. It verified document PUT, confirmation, extraction, downloaded bytes and foreign-tenant rejection. The recording flow verified upload, confirmation, playback bytes, deterministic transcription and summary, and task conversion. Two authenticated browsers verified comments, replies, reactions and realtime events. Hybrid search returned the meeting. This run used local upload validation and deterministic meeting AI. Hosted storage, an external scanner and managed transcription remain separate acceptance checks.

## Hybrid search

The unchanged workload used 104,480 searchable objects, eight clients and 3,600 HTTP requests. All requests succeeded. All 24 expected lexical-semantic fixture probes ranked first in each run, in hybrid and vector modes, without wrong-project documents. Each run published and processed its 240 tracked events.

| Run | Search p50 / p95 / p99 (ms) | Search requests/sec | Common / varied search p95 (ms) |
| --- | --------------------------- | ------------------- | ------------------------------- |
| 1   | 392.56 / 671.35 / 750.45    | 18.38               | 510.11 / 740.28                 |
| 2   | 318.79 / 495.76 / 586.20    | 23.41               | 492.70 / 512.14                 |
| 3   | 323.23 / 524.87 / 591.23    | 22.98               | 503.46 / 534.24                 |

The final mean search p95 was 563.99 ms, compared with 409.28 ms in the initial Phase 28.1 run, 737.05 ms in Phase 28 and approximately 406 ms in Phase 21.1. The separate eight-request first-use sample had 390.24 ms p95 with a fresh API process and retained PostgreSQL buffers. A cold PostgreSQL cache was outside that sample. The eight instrumented requests measured medians of 278.04 ms lexical retrieval, 93.41 ms vector retrieval, 19.26 ms authentication, 1.58 ms embedding, 0.70 ms fusion and 0.02 ms reranking. The branches overlap. Prisma statement timing also overlaps and cannot be used to infer connection-pool wait.

Representative `EXPLAIN (ANALYZE, BUFFERS)` queries used the tenant updated-time index for a common task term (0.47 ms), the title and description trigram indexes for a selective term (7.94 ms), and tenant-scoped chunk and document indexes for the vector query (29.68 ms). The vector query touched 3,736 cached blocks. The full-pipeline profile identifies lexical retrieval as the largest measured branch. Both Phase 28.1 benchmark sequences met the threshold without changes to search code or indexes. The first returned to the historical latency range, and the post-fix sequence averaged between the Phase 21.1 and Phase 28 results. Phase 28 lacked comparable stage timings, so the original slowdown?s cause remains unproven. [Benchmark, quality probes and query plans](phase-28.1-benchmark.json)

## Changes and reproduction

The signed upload check found that `packages/storage/src/s3-storage.service.ts` emitted an SDK-generated CRC32 for the empty body used during presigning. The browser sends the file after signing. The upload signer now calculates checksums only when the operation requires one. Signed content length, conditional creation and authenticated confirmation remain in place. Regular S3 client operations retain the SDK checksum defaults. The regression assertion is in `tests/unit/storage-service.spec.ts`. [AWS S3 request presigner](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/Package/-aws-sdk-s3-request-presigner/)

The phase also updates `apps/web/tests/phase-28-live.mjs`, adds `phase-281-api.mjs` and `phase-281-operations.mjs`, adds upload diagnostics to `phase-25-live.mjs`, and updates the release records. The API harness uses the real Nest module in a guarded local subprocess so only the test runner can retrieve its generated invitation code. The tests use dedicated databases and loopback ports. This phase adds no migrations, routes, event contract changes or dependencies.

```powershell
# Provision four disposable nexora_release_* databases and set their URLs as documented.
pnpm release:verify
# Use a separate migrated nexora_release_phase28_demo_* database as DATABASE_URL.
$env:PLAYWRIGHT_CHANNEL = 'msedge'
node apps/web/tests/phase-28-live.mjs --operations
# Use a migrated local nexora_release_phase25_* database and a private loopback S3-compatible bucket.
node apps/web/tests/phase-25-live.mjs
```

For the operations test, start local Kafka and Redis and set `PHASE28_KAFKA_PORT` and `PHASE28_REDIS_PORT` if they use alternate loopback ports. For the binary test, set `STORAGE_DRIVER=s3`, the `S3_*` bucket settings, and allow `http://127.0.0.1:5187` from the bucket's CORS policy. Both scripts use the built API, worker and realtime applications. Follow the [load runbook](../../tests/load/README.md) for environment variables and profiling, and the [provider checklist](phase-28.1-provider-checklist.md) for credentialed acceptance.

## Remaining acceptance

- **Mandatory local verification.** The cumulative gate passed. The release matrix still records incomplete live coverage of authenticated Figma variants, independent checks across all controls, and failure and reconnect states beyond the exercised workflows.
- **Credentialed verification.** Hosted AI, GitHub, Google Calendar, Stripe sandbox, email and hosted object storage need the test resources in the provider checklist. A capability can be deferred only by explicitly excluding it from the accepted Phase 29 scope. No deferral was granted.
- **Known contract and deployment limitations.** Hosted outbound agent action transport, streaming or persisted Copilot conversations and full audit-history browsing remain limited or unavailable. SMTP has no working transport. If SMTP delivery is required, an adapter and sandbox receipt check remain open. Resend is the integrated credentialed alternative. The local suite does not cover replicated production infrastructure or OTLP collector delivery.
