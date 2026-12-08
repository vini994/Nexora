# Backend release report

## Phase 21.1 remediation

**Decision: READY for frontend integration under the documented release gate.** All 18 checks passed. Search p95 met the target in three consecutive comparable runs.

The Phase 21 release baseline was 2,522.17 ms and 2,186.63 ms p95 at eight clients. Phase 21.1 preserved the 104,480 searchable objects, eight clients, 25 requests per client per scenario, hybrid query mix, local deterministic 1,536-dimension embeddings and the below-1,000 ms threshold. The full release decision uses the uninstrumented three-run gate.

### Confirmed bottlenecks and changes

- The engine sends the query embedding as text. With a generic prepared plan, the original vector expression converted that parameter for each row. An isolated forced-generic-plan comparison measured **354.229 ms** for the per-candidate cast and **9.250 ms** for a scalar InitPlan that converts the parameter once. Materializing the bounded nearest-candidate result also avoids recomputing distance for similarity. The scoped vector query still uses exact cosine distance.
- A selective phrase returned no task matches after scanning about 18,000 tenant rows. Under the initial workload, four representative plans took 218 to 238 ms. The indexed follow-up used a bitmap OR over the title and description trigram indexes and took 5.573 ms. That follow-up is illustrative because the concurrent workload varied. The benchmark's final selective plan also used both GIN indexes. The broad keyword plan continued to stop through the existing tenant and update-time index. Existing English full-text GIN indexes do not accelerate the current substring operators.
- Owners and admins already receive every supported entity type. The API now skips their unused role-permission lookup and selects only the role and status from the current membership. Other roles still fetch live permissions and project memberships. There is no response or embedding cache to invalidate.

The new migration enables `pg_trgm` and adds three partial GIN indexes on live tasks and comments. The PostgreSQL deployment role needs the extension installed and permission to create it. Index creation can hold write locks. The existing HNSW index remains available. The representative vector plans used tenant bitmap filtering and exact top-N sorting, so no ANN settings or ranking approximation were introduced.

### Pipeline profile

These are p95 wall-clock stage timings from the 200-request instrumented search scenario. Prisma time is a sum across statements and can exceed the request time because the lexical and vector branches overlap. Authorization is service time outside the provider. The final stage covers response serialization and framework completion together.

| Stage                                      | Before ms | After ms |
| ------------------------------------------ | --------: | -------: |
| JWT and session guard                      |     74.79 |    28.43 |
| Search authorization and query preparation |     61.59 |    14.69 |
| Query embedding                            |      1.94 |     2.27 |
| Lexical retrieval                          |    783.42 |   240.29 |
| Vector retrieval with embedding            |  2,233.17 |    54.67 |
| Reciprocal Rank Fusion                     |      0.79 |     1.03 |
| Reranking                                  |      0.03 |     0.04 |
| Serialization and request finish           |      1.95 |     1.07 |
| Cumulative Prisma statement waits          |  3,239.28 |   377.91 |

The median Prisma statement count fell from 19 to 18. The Prisma measurements include pool acquisition, transport and server execution. They cannot isolate client-side pool wait. PostgreSQL activity sampling found no lock wait in the search samples, and the backend retained the same ten-connection limit per process. The test isolates the repeated conversion in the generic plan without attributing all elapsed time to pool queuing.

The instrumented benchmark reached **281.11 ms p95** and 35.61 requests per second with zero HTTP errors. The earlier instrumented attempt with trigram indexes and a single distance expression still took **1,603.62 ms p95** before changing parameter conversion. The initial instrumented baseline was **2,306.28 ms p95**. The [measurement artifact](phase-21.1-benchmark.json) contains the profile-stage summaries and execution plans.

### Release verification

The targeted search, dashboard contracts and security suites passed **32 tests**. A search-only diagnostic on a fresh database clone completed eight requests at **265.41 / 279.81 / 279.81 ms p50/p95/p99**, 28.44 requests per second and zero HTTP errors. Database counters recorded 538 block reads and 11,408 buffer hits. This measures the first search batch with newly copied relation files and a fresh API process. The copy can warm underlying storage caches.

### Three consecutive release runs

| Run                    | Search p50 ms | Search p95 ms | Search p99 ms | Search requests/s | HTTP errors |
| ---------------------- | ------------: | ------------: | ------------: | ----------------: | ----------: |
| Phase 21 gate baseline |      1,635.21 |      2,186.63 |      2,625.60 |              5.35 |          0% |
| Phase 21.1 run 1       |        259.90 |        410.00 |        562.71 |             27.43 |          0% |
| Phase 21.1 run 2       |        291.44 |        401.88 |        474.22 |             26.06 |          0% |
| Phase 21.1 run 3       |        262.13 |        406.30 |        487.36 |             28.54 |          0% |

The gate completed 3,600 workload requests with zero HTTP errors. Each run processed all 240 task-update events. In every run the expected document ranked first on all 12 vector and 12 hybrid queries, with zero foreign-project document results. The 102-case authorization matrix, Kafka broker interruption and worker crash recovery also passed.

The warm runs interleaved common and varied queries, following the original workload. The values are ranges across the three runs. Throughput shows each cohort's contribution to the combined search workload.

| Warm cohort            |           p50 ms |           p95 ms |           p99 ms |     Requests/s | HTTP errors |
| ---------------------- | ---------------: | ---------------: | ---------------: | -------------: | ----------: |
| Common rollout query   | 280.08 to 320.85 | 414.11 to 513.04 | 476.14 to 577.66 | 13.55 to 14.84 |          0% |
| Varied runbook queries | 228.09 to 276.27 | 338.70 to 384.39 | 364.70 to 456.13 | 12.51 to 13.70 |          0% |

`pnpm release:verify` exited successfully after Prisma validation and generation, format, lint, build, typecheck, OpenAPI drift, **184 unit**, **7 live integration** and **227 E2E** tests. The empty database applied all 15 migrations. The populated rehearsal upgraded from 13 to 15, preserved both fixture tasks and backfilled the expected milestone.

These measurements qualify the documented local workload. Higher concurrency, production corpus distributions, hosted embedding latency and replicated infrastructure performance were not measured. See the [runbook](../../tests/load/README.md) for reproduction and the [Phase 21.1 record](phase-21.1.md) for the implementation inventory.

## Phase 21 baseline (superseded)

**Decision: NOT READY for the frontend integration release gate.** The target was p95 hybrid search below 1,000 ms with eight concurrent clients. The measured p95 was 2,522.17 ms on the first run and 2,186.63 ms in the full release gate. The gate returned exit code 1 for the search threshold. The run also found project authorization gaps in agent read paths, which are covered by the Phase 21 fixes and retests below.

## Performance evidence

Measured December 8, 2026, at 19:21 IST. Windows 10 build 19045, Node 24.13.0, Intel Core i5-8365U at 1.60 GHz, 8 logical CPUs, 15.82 GiB host RAM. Docker Desktop had 8 logical CPUs and 7.67 GiB RAM. PostgreSQL 16.16 and pgvector 0.8.7 ran alongside Redis and Kafka 3.9.0. PostgreSQL used 128 MB shared buffers, 4 MB work memory, a 100-connection server limit and a Prisma connection limit of 10 per backend process. The API, worker, realtime server and load client shared the host. The workload used local deterministic 1,536-dimensional embeddings, one chunk per document, and no hosted AI calls.

The dataset contained **104,480 searchable objects** across 4 tenants and 20 users. It included 80 projects, 72,000 tasks, 25,600 comments, 4,800 documents, 2,000 meetings, 4,800 indexed vectors, 74,960 dependency edges and 160 agent runs. Workload clients logged in as a tenant owner and cycled through the four workspaces. The load alternated a common rollout query and a selective runbook-marker query. After warm-up, each scenario ran 8 clients with 25 requests each.

| Scenario            | Requests |   p50 ms |   p95 ms |   p99 ms | Requests/s | HTTP error rate | Peak DB connections / active |
| ------------------- | -------: | -------: | -------: | -------: | ---------: | --------------: | ---------------------------: |
| Hybrid search       |      200 | 1,717.69 | 2,522.17 | 2,652.18 |       5.10 |              0% |                      16 / 12 |
| Workspace dashboard |      200 |   209.48 |   337.48 |   378.38 |      35.76 |              0% |                       16 / 8 |
| Project overview    |      200 |   100.48 |   157.83 |   180.77 |      74.43 |              0% |                       16 / 4 |
| Dependency impact   |      200 |    83.97 |   119.95 |   146.38 |      90.94 |              0% |                       16 / 7 |
| Task mutation       |      200 |   157.59 |   255.67 |   279.42 |      47.44 |              0% |                       17 / 8 |
| Mixed               |      200 |   132.69 | 2,065.19 | 3,107.58 |      15.23 |              0% |                      17 / 11 |

The full release-gate rerun also completed 1,200 requests with zero HTTP errors. Search p50/p95/p99 was 1,635.21/2,186.63/2,625.60 ms at 5.35 requests per second. Mixed p95 was 2,336.59 ms. All task-update events were processed in both runs.

The [measurement artifact](phase-21-benchmark.json) retains status distributions, sampled database counters and the query plan trees. Latency includes the HTTP exchange and JSON decoding. Peak active connections were sampled at 250 ms intervals with a separate database connection. Zero lock waits were observed in the samples. PostgreSQL peaked at 759.37% CPU in ten Docker samples spanning the workload, where 100% is one logical CPU. Search reported 2,340,488 shared buffer hits and 7,838 reads in database-wide counters, a 99.67% hit rate. Database counters include concurrent background operations. Redis supported request admission and realtime. Search and dashboard responses had no shared response cache.

### Query plans and retrieval

| Representative query          | Execution ms | Shared hit blocks | Observed plan                                                              |
| ----------------------------- | -----------: | ----------------: | -------------------------------------------------------------------------- |
| Broad keyword task slice      |        0.167 |                11 | Backward scan on `tasks_tenant_id_updated_at_idx` stopped after 40 rows    |
| Tenant vector slice           |        8.664 |             3,735 | Tenant bitmap scans, scoped joins and top-N exact cosine sort              |
| Dashboard grouped task counts |        9.299 |               763 | Tenant bitmap heap scan and hash aggregate over 17,920 non-milestone tasks |

The broad task slice stopped quickly. Selective substring matching can read much further in that index. The keyword branch uses case-insensitive substring predicates, so the existing full-text GIN indexes do not accelerate those predicates. The vector plan evaluated 1,200 tenant chunks and did not choose the global HNSW index. A hot buffer rate and sampled CPU saturation point to CPU and combined query work as the next investigation, with no sampled lock contention. Statement-level production sampling is needed to attribute the full HTTP tail across the multi-entity keyword branch, vector distance calculations and connection queuing. The release does not assume increasing the pool or enabling a response cache will meet the target.

A separate single-client probe captured Prisma statement timings directly from the search provider. The common query issued 19 SQL statements and took 86 to 186 ms across three samples. The selective query issued 17 statements and took 132 to 164 ms. Its task substring lookup took 76 to 100 ms and its vector branch took 58 to 63 ms. These timings exclude HTTP and authentication and identify where to profile next. Configure production Prisma pools through the URL's `connection_limit` setting, which is the setting the application passes into the client.

All 12 exact-text probes ranked their expected fixture document first in vector mode and hybrid mode. Across 24 requests there were zero documents from a different project. These tests exercise retrieval plumbing and scope with synthetic hashed vectors. Semantic relevance, ANN recall against production labels and provider latency remain unmeasured.

### Worker and event lag

All 240 task-update outbox records were published and processed. Publication p50/p95/p99 was 931/1,396/1,501 ms. End-to-end marker commit p50/p95/p99 was 1,276/2,181/2,294 ms. The worker-process test terminated a warmed worker, observed publication while it was down, and found one processed marker after restarting it. That recovery took 29,457 ms from outbox creation to marker commit. The shared one-broker setup emitted coordinator and rebalance warnings during startup.

An isolated Kafka 3.9.0 broker was paused for 5,698 ms. The publisher retained the durable outbox row with one failure recorded. Recovery delivered the event and committed one effect 6,555 ms after the interruption began. The isolated broker was removed after the test.

## Verification outcomes

| Check                                         | Actual result                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Prisma validation and generation              | Passed                                                                                                                          |
| Clean migration rehearsal                     | Passed, 14 migrations applied                                                                                                   |
| Populated migration rehearsal                 | Passed, 13 to 14 migrations, two existing tasks preserved, one milestone backfilled, repeated deployment had no pending changes |
| Format, lint, typecheck, build, OpenAPI drift | Passed                                                                                                                          |
| Unit                                          | Passed, 184 tests across 28 suites                                                                                              |
| Live PostgreSQL, Redis and Kafka integration  | Passed, 7 tests across 3 suites                                                                                                 |
| End-to-end and security                       | Passed, 227 tests across 20 suites                                                                                              |
| Five-role authorization matrix                | Passed, 30 allowed reads, 64 denied reads, 8 empty restricted searches                                                          |
| Deterministic demo re-seed                    | Passed, 294 searchable objects on both runs                                                                                     |
| Worker process and isolated broker recovery   | Passed                                                                                                                          |
| Benchmark search p95 threshold                | Failed, 2,522.17 ms initially and 2,186.63 ms on rerun against a target below 1,000 ms                                          |
| Production provider and topology validation   | Unexecuted                                                                                                                      |

The full `pnpm release:verify` command passed 17 of 18 checks. The performance check failed on search p95. Its HTTP error, retrieval scope and outbox convergence checks passed.

The authorization matrix initially returned a private project agent record to a manager without project access. The current project-scoping checks closed that path, and the same matrix passed after rebuilding. The first E2E run also found a typing error in a new search regression. The corrected full run passed all 227 tests.

## Security and availability evidence

- Live Kafka tests exercise a refused broker connection followed by successful replay from the pending outbox, duplicate delivery across the broker-ack window, consumer retry exhaustion, persisted and Kafka DLQ delivery, and replay with the same event ID.
- API regressions cover simultaneous optimistic task mutation, dependency cycle creation, concurrent quota reservation, approval replay, agent execution and linkage between run, action, approval and audit.
- Authorization evidence includes five tenant roles and scoped fixtures plus dedicated suites for jobs, billing, integrations, sessions, realtime, documents, AI and provider callbacks. The role matrix is representative, with exhaustive route-by-role and resource-state combinations outside this rehearsal.
- Replicated broker failover, termination after an external provider accepts an effect, and production browser testing remain unexecuted. The consumer tests establish the database effect and retry guarantees exercised by their fixtures.

## Deployment prerequisites and remaining work

Use the 14 verified migrations, PostgreSQL with pgvector, Redis, Kafka, and current service configuration. Provision object storage, scanner, allowed browser origins and permitted providers per the existing runbooks for a deployed environment. Monitor outbox publication age, retry/DLQ counts, consumer lag and database connection utilization. Use the [runbook](../../tests/load/README.md) to reproduce the checks and the [integration guide](../frontend/api-integration-guide.md) for contract consumers.

Before passing the release gate, profile the text and vector branches under the mixed workload, test index or retrieval changes against the same ranking and authorization cases, and rerun the eight-client experiment. Rehearse replicated broker failover and production embedding conditions separately. The measured search failure blocks READY under the current gate.
