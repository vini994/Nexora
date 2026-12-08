# Backend release workloads

Phase 21 uses the Node.js HTTP client as a closed-loop load generator. It runs on the supported Node runtime, calls the same authenticated REST endpoints as an application and requires no k6 binary or dependency. Each logical client sends the next request after receiving and parsing the prior response. This measures latency under concurrency. The closed-loop model can understate latency during stalls compared with a fixed arrival rate.

## Set up an isolated run

1. Run `docker compose up -d --wait postgres redis kafka`.
2. Create four empty local PostgreSQL databases with the `nexora_release_` prefix. Set `RELEASE_EMPTY_DATABASE_URL` and `RELEASE_UPGRADE_DATABASE_URL` for the fresh and staged migration rehearsals. Use separate databases for `TEST_DATABASE_URL` and `RELEASE_DATABASE_URL`.
3. Set `RELEASE_PASSWORD` to a disposable password of at least 16 characters. Configure local `REDIS_URL` and `KAFKA_BROKERS` if you use ports other than the default. Reserve the release HTTP port and the next port for Socket.IO. `RELEASE_API_ORIGIN` defaults to `http://127.0.0.1:3210`.
4. Run `pnpm release:verify` from the repository root. Each command prints a result. The final JSON records which checks passed or failed. The command returns a failure status when any check fails, including when search p95 reaches one second.

The migration rehearsal requires two fresh databases on each run. Use new database names to repeat it. Seeding and benchmark execution support reusing the benchmark database. Avoid running other local consumers in the same Kafka worker groups or other heavy workloads during a measurement.

## Run individual checks

```powershell
$env:DATABASE_URL = $env:RELEASE_DATABASE_URL
pnpm prisma:migrate:deploy
pnpm prisma:generate
pnpm build
pnpm release:seed benchmark
pnpm release:local --authorization
pnpm release:local --benchmark
pnpm release:local --worker-recovery
pnpm release:broker-recovery
```

`RELEASE_CONCURRENCY` and `RELEASE_ITERATIONS` default to 8 and 25 per client and scenario. `RELEASE_POOL_SIZE` sets the Prisma connection limit used by each local backend process. It defaults to the value in the URL or 10. Set `RELEASE_REPORT_PATH` to retain the metrics separately from the default `release-benchmark.local.json`.

The benchmark runs hybrid search, workspace and project dashboards, dependency impact, optimistic task changes and a mixed workload. It records nearest-rank percentiles for successful responses, HTTP status distributions, throughput across all attempts, sampled PostgreSQL activity, block counters and actual query plans. Worker lag measures task outbox creation to publication and database effect commit. The worker recovery check warms up a consumer, terminates the local worker subprocess, publishes while it is down, and waits for the replacement worker to process the event exactly once.

The broker recovery command starts, pauses and removes a disposable Kafka 3.9.0 container from the locally available Compose image. It uses loopback port 19092 by default. Use `RELEASE_FAULT_KAFKA_PORT` to avoid conflicts. Docker access is required. The regular Kafka container stays available.

## Demo

Create a separate local `nexora_release_` database for `RELEASE_DATABASE_URL`. Migrate and build as above, then run `pnpm release:seed demo` and `pnpm release:local`. Log in using `phase21-0-owner@example.test` and the disposable password, or use `phase21-0-viewer@example.test` to see one project. Use `/docs`, `/v1/dashboards/tenant` and project details to inspect the rollout. Try a search for `Release runbook marker 0 0 authentication rollout`. The app, worker and realtime processes use a local LLM, deterministic embeddings, in-memory object storage and the local billing provider. Seeded documents contain searchable chunks and metadata. Binary uploads can be exercised through separate test fixtures.

The demo creates the same entity IDs and relationships on retries. Password hashes use fresh salts. The fixtures model launch milestones, linked work, meetings, review comments and pending approvals. They contain no imported workspace data.

## Search profiling and release repetition

The release gate runs the original workload three times with eight clients and 25 requests per client per scenario. Every run must pass the existing sub-one-second search p95 threshold, return zero HTTP errors, and retrieve the known document at rank one in both vector and hybrid modes.

`RELEASE_SEARCH_PROFILE` is an optional path for JSONL request-stage measurements. Use it with `pnpm release:local --benchmark` on a disposable database. The instrumented run is a diagnostic and is excluded from the release sequence. It records timings and statement counts without query text, candidate payloads or credentials.

Use `pnpm release:local --cold-search` on a fresh disposable clone of the benchmark database to measure the first batch with cold PostgreSQL relation buffers. A template copy can leave host or storage caches warm. The cold run measures eight requests before dataset counts or search warm-up. The gate reports common and varied cohorts during its unchanged combined workload.
