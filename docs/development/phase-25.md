# Phase 25 — Knowledge workspace and realtime collaboration

## Implementation

- The document library uses authorized project selection, cursor pagination, direct signed uploads, confirmation, processing status, extracted text, download and deletion. The browser reuses an upload reservation when retrying a transfer or confirmation. Extraction text loads on demand and is displayed as text.
- Meetings use the existing list, detail, create, edit and delete APIs. Recordings can be attached by approved URL or uploaded directly using a file reservation. Meeting detail displays processing/failure state, playback, timestamped transcripts, persisted summaries, decisions, risks and action items. Converting an action item calls the backend conversion operation and uses its persisted task link.
- Global search uses the Phase 21.1 hybrid provider. It debounces input, aborts obsolete requests, filters entity types, displays snippets as text, and pages by the server's next offset. It deduplicates repeated result IDs across pages.
- Task, project, meeting and document discussions support replies, mentions and idempotent reactions. The workspace timeline is reachable from Recent activity. Authorized Socket.IO rooms deliver comment and reaction hints. Reconnection re-subscribes and refreshes scoped REST data. The sidebar shows an expiring count of observed teammates.

## Contracts and migration

- Added managed recording upload URL, confirmation and playback URL operations on `/v1/meetings/{id}/recording`. Meeting details include the summary and managed playback availability. A confirmed recording is queued through the transactional outbox. Its event identity fences stale worker results. A durable expiration job cleans abandoned reservations and workspace deletion removes persisted recordings.
- Added comment `parentId`, per-caller reaction summaries, and PUT/DELETE reaction operations. Socket.IO protocol v1 adds `subscribe:comments` and the `comment.reaction_changed` invalidation hint.
- Migration `20261210150000_phase25_workspace_collaboration` adds optional meeting and comment fields, a reaction table and a composite foreign key that keeps a reply within the same tenant and source entity. Existing rows remain readable.

## Security and behavior

- Upload tickets and storage keys are tenant- and meeting-scoped. The worker revalidates membership and project write access, verifies audio signatures and applies the existing malware policy. Managed audio playback requires a verified recording and resource authorization. The database persists the recording reference rather than its signed playback URL.
- Hybrid search enforces parent-meeting and project visibility before returning meeting titles, decisions and action items. Archived and cross-tenant meeting evidence is excluded.
- Discussion reads and writes check source-resource permissions. Realtime rechecks current access at subscription and delivery. Presence exposes tenant-level status and carries no active resource identifier in shared broadcasts. User and tenant scopes isolate browser caches.

## Files

- Browser integration and tests in `apps/web/src/{app,client,features,shared}`, `apps/web/src/index.css`, and `apps/web/tests`.
- API changes in `apps/api/src/modules/{comments,meetings,governance,jobs}` and its generated OpenAPI response schemas.
- Worker and realtime changes in `apps/worker/src/{consumers,services}` and `apps/realtime/src`.
- Shared changes in `packages/{api-client,contracts,database,intelligence,search,storage}`. Prisma schema and one additive migration in `prisma/`. Domain E2E coverage in `tests/e2e`.
- Updated `.env.example`, README, frontend API integration guide and feature-to-API mapping.

## Local verification

Start Docker Compose. Use a new database with a name beginning with `nexora_release_phase25_` for tests and set `DATABASE_URL` and `TEST_DATABASE_URL` to that database. Set `REDIS_URL` and `KAFKA_BROKERS` to the local services. For browser binary transfers, configure the API and worker to share a private S3-compatible bucket. Allow the exact frontend origin, GET, HEAD and PUT, and the signed request headers. Local Vite can use a loopback HTTP storage endpoint. Deployed browser transfers require HTTPS.

```powershell
docker compose ps
pnpm exec prisma validate
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm lint
pnpm typecheck
pnpm build
pnpm openapi:check
pnpm test:unit --runInBand
$env:RUN_LIVE_INFRA_TESTS = 'true'
pnpm test:integration --runInBand
Remove-Item Env:RUN_LIVE_INFRA_TESTS
pnpm test:e2e --runInBand --runTestsByPath tests/e2e/documents-storage.e2e-spec.ts tests/e2e/meetings-pipeline.e2e-spec.ts tests/e2e/search-hybrid.e2e-spec.ts tests/e2e/comments-activities.e2e-spec.ts tests/e2e/realtime-websockets.e2e-spec.ts tests/e2e/security-governance.e2e-spec.ts
$env:PLAYWRIGHT_CHANNEL = 'msedge'
pnpm test:web --grep-invert "Figma screenshot parity"
node apps/web/tests/phase-25-live.mjs
```

Run the live smoke test from the repository root after building. With `STORAGE_DRIVER=s3` and a dedicated loopback S3-compatible endpoint, it also exercises real browser binary transfers. To launch the regular app, run `pnpm dev:api`, `pnpm dev:worker`, `pnpm dev:realtime` and `pnpm dev:web` in separate terminals. Follow the isolated reference instructions in the [Phase 22.1 report](phase-22.1.md) to enable screenshot comparisons.

## Verification results

| Check                                              | Result                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma validation, generation and deployment       | Passed. All 16 migrations applied to a fresh Docker PostgreSQL database. Applying the additive Phase 25 migration to the populated Phase 24 fixture preserved its two existing task rows.                                                                                                                                 |
| Workspace lint, typecheck, build and OpenAPI drift | Passed.                                                                                                                                                                                                                                                                                                                   |
| Unit and live infrastructure integration           | Passed 184 unit tests and seven integration tests across PostgreSQL, Redis, Kafka and outbox recovery.                                                                                                                                                                                                                    |
| Production transcription adapter                   | Passed 10 focused transcription and extraction unit tests, including multipart audio, segment timestamps, and rejection before an invalid file can reach the provider. HTTP responses were mocked.                                                                                                                        |
| Production recording orchestration                 | Passed the 15-test meeting suite against Docker PostgreSQL and Redis. The test exercised the paid adapter with mocked HTTP responses, one durable job for duplicate events, a persisted summary and two usage ledger entries.                                                                                             |
| Targeted backend E2E                               | Passed 85 tests across six suites. Includes managed recording confirmation, action conversion, comment and reaction authorization, restricted hybrid search evidence, workspace recording deletion and Socket.IO. The storage fixtures use the test storage service.                                                      |
| Two-user live browser smoke                        | Passed with the real API, worker, PostgreSQL, Redis, Kafka and Socket.IO. Verified summary and task conversion, live comments/replies/reactions, cross-tenant rejection and hybrid search. The development worker used deterministic meeting providers.                                                                   |
| Live S3-compatible browser transfers               | Passed with the existing S3 driver against an isolated S3rver fixture. Verified direct signed PUT, confirmation, Kafka document extraction, exact download bytes, signed audio upload, scanning policy, playback bytes and cross-tenant download denial. The storage server was installed only in ignored test artifacts. |
| Functional browser regression                      | The final serial browser run passed all 10 functional tests across Phases 22 through 25.                                                                                                                                                                                                                                  |
| Figma screenshot parity                            | Passed the final desktop and mobile comparisons, 35 screenshot pairs per viewport. Earlier parallel runs had intermittent capture differences. The test setup gives demo and live Vite previews separate caches and disables hot reload during verification.                                                              |

## Production provider configuration

Set `MEETING_AI_PROVIDER=openai` on the API and worker to enable the managed PCM WAV pipeline. Configure `LLM_API_KEY`, the deployment's extraction `LLM_MODEL`, and `AI_MODEL_RATES` entries for both `openai/whisper-1` and `openai/<LLM_MODEL>`. Set the Whisper input rate in currency per million audio seconds. The metering ledger records a conservative rounded-up audio-second charge as input quota units and identifies that unit in metadata. Extraction uses the existing token-based metering. Configure malware scanning before using this path outside development.

The paid path accepts standard PCM WAV with a bounded duration of 30 minutes and the existing file-size limit. OpenAI provides segment timestamps. Speaker labels are unavailable on this path. Verify model availability before enabling this integration. Public recording URL ingestion remains available to the local/test pipeline. Before any provider call, the worker fences the job and reserves AI budget. An uncertain paid attempt is held for operator reconciliation. Operators can inspect the job and DLQ, confirm provider usage and resolve the attempt before authorizing another upload. [OpenAI transcription contract](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create/).

## Remaining limitations

- The production provider path requires configured credentials, metering rates and a malware scanner. A paid test with real speech and production provider credentials was unexecuted.
- Standalone decisions and integration activity have no dedicated source detail screens. Their authorized results remain previewable. Search offsets use the existing ranked-candidate window, which can shift when the index or requested offset changes.
- The Phase 21.1 performance benchmark and full backend release gate were outside this verification run. Existing benchmark configuration and thresholds were preserved.

**Verdict — NOT READY for production meeting intelligence.** The local workflow and verified authorization checks support development and QA.
