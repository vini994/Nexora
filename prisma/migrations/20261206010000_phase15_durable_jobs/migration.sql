BEGIN;

-- CreateEnum
CREATE TYPE "BackgroundJobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'TASK_DUE_SOON' AFTER 'TASK_OVERDUE';
ALTER TYPE "NotificationType" ADD VALUE 'DAILY_DIGEST' AFTER 'TASK_DUE_SOON';
ALTER TYPE "NotificationType" ADD VALUE 'WEEKLY_PROJECT_HEALTH' AFTER 'DAILY_DIGEST';

-- AlterTable
ALTER TABLE "notification_preferences" ADD COLUMN     "time_zone" VARCHAR(128) NOT NULL DEFAULT 'UTC';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "in_app" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" VARCHAR(48) NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "status" "BackgroundJobStatus" NOT NULL DEFAULT 'PENDING',
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 4,
    "timeout_ms" INTEGER NOT NULL DEFAULT 120000,
    "lease_token" UUID,
    "lease_expires_at" TIMESTAMP(3),
    "last_started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "payload" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "failure_code" VARCHAR(48),
    "failure_message" VARCHAR(500),
    "safe_to_retry" BOOLEAN NOT NULL DEFAULT true,
    "manual_retries" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "background_jobs_status_kind_scheduled_at_idx" ON "background_jobs"("status", "kind", "scheduled_at");

-- CreateIndex
CREATE INDEX "background_jobs_status_lease_expires_at_idx" ON "background_jobs"("status", "lease_expires_at");

-- CreateIndex
CREATE INDEX "background_jobs_tenant_id_status_last_started_at_idx" ON "background_jobs"("tenant_id", "status", "last_started_at");

-- CreateIndex
CREATE INDEX "background_jobs_tenant_id_created_at_id_idx" ON "background_jobs"("tenant_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_tenant_id_kind_key_key" ON "background_jobs"("tenant_id", "kind", "key");

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
