# Background job operations

Start the API and worker with the same migrated PostgreSQL database. The worker schedules recurring jobs and runs approval and search maintenance. API replicas handle deadline, digest, integration and agent jobs. Kafka carries the transactional outbox, including notification deliveries and job failure events.

## Lifecycle

Pending jobs become eligible at their scheduled time. Admission serializes across replicas, picks the least recently served eligible tenant and limits active leases to eight globally and one per tenant. Each runner handles one job at a time. A claim increments attempts and sets a unique token and execution deadline. Safe database handlers commit effects and completion together. The default lease is two minutes.

Expired safe jobs can be reclaimed after backoff with jitter. Lease checks fence stale writes. Permanent or exhausted jobs go to the database dead-letter table and enqueue `job.failed` on `nexora.jobs-dlq`. Tenant admins can cancel pending jobs and retry a replay-safe job exhausted by transient errors once. Running jobs cannot be cancelled through the job endpoint because a provider call may be in flight.

The worker seeds five-minute checks for deadlines, digests and approval expiry, hourly incremental integration sync and daily pgvector repair. Stable keys and scheduler serialization deduplicate jobs across replicas. An upcoming or overdue alert is keyed to its due date. Blocked escalation is keyed to the UTC day. Digests are eligible at 09:00 local time and weekly health reports on local Monday. Fully missed days do not generate historical digests.

## Recovery

1. Inspect the job through the tenant admin API. Correlate its UUID with the dead-letter record, the outbox causation ID and worker logs.
2. Resume a stalled safe job by restoring a runner. After exhaustion, retry through the API once the dependency recovers.
3. For `RECONCILIATION_REQUIRED`, inspect the provider, integration cursor, agent action or notification delivery before resolving. Keep the original job and dead-letter row. Pending notifications in SENDING or UNCERTAIN require verification before resending.
4. An operator can clear the integration scheduling hold by changing the reconciled job's failure code to `RECONCILED` in a tenant-, job-, kind- and status-constrained update. This lets the next regular interval run. It does not replay the original attempt.
5. Verify claimed agent actions and consumed approvals before closing an uncertain run. Start any replacement work through a fresh authorized run and the normal approval gates.
6. Set `JOBS_ENABLED=false` across API and worker replicas and restart them to pause scheduling and claims. Existing executions can finish or expire. Restore the flag after recovery.

## Limits

An already in-flight external request may finish after its lease expires. Incremental sync processes one provider page per interval. Weekly health paginates visible projects in batches of 50 per recipient. Deadline rules target up to 50 authorized recipients per alert. Live SMTP and external agent providers retain the gaps recorded in Phase 14.
