BEGIN;

-- CreateEnum
CREATE TYPE "WorkspaceInsightStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'RESOLVED', 'CONFIRMED');

-- AlterTable
ALTER TABLE "agent_runs" ADD COLUMN     "project_restricted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "project_id" UUID;

-- CreateTable
CREATE TABLE "workspace_intelligence" (
    "project_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "applied" INTEGER NOT NULL DEFAULT 0,
    "snapshot" JSONB,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_intelligence_pkey" PRIMARY KEY ("project_id")
);

-- CreateTable
CREATE TABLE "workspace_insights" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "key" VARCHAR(180) NOT NULL,
    "kind" VARCHAR(48) NOT NULL,
    "status" "WorkspaceInsightStatus" NOT NULL DEFAULT 'OPEN',
    "present" BOOLEAN NOT NULL DEFAULT true,
    "details" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,
    "last_notified_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_signals" (
    "project_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "key" VARCHAR(180) NOT NULL,
    "entity_type" VARCHAR(32) NOT NULL,
    "entity_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "workspace_signals_pkey" PRIMARY KEY ("project_id","key")
);

-- CreateIndex
CREATE INDEX "workspace_intelligence_tenant_id_idx" ON "workspace_intelligence"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_intelligence_tenant_id_project_id_key" ON "workspace_intelligence"("tenant_id", "project_id");

-- CreateIndex
CREATE INDEX "workspace_insights_tenant_id_project_id_status_idx" ON "workspace_insights"("tenant_id", "project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_insights_tenant_id_project_id_key_key" ON "workspace_insights"("tenant_id", "project_id", "key");

-- CreateIndex
CREATE INDEX "workspace_signals_tenant_id_project_id_occurred_at_idx" ON "workspace_signals"("tenant_id", "project_id", "occurred_at");

-- CreateIndex
CREATE INDEX "notifications_project_id_idx" ON "notifications"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_tenant_id_id_key" ON "projects"("tenant_id", "id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_intelligence" ADD CONSTRAINT "workspace_intelligence_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_insights" ADD CONSTRAINT "workspace_insights_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_signals" ADD CONSTRAINT "workspace_signals_tenant_id_project_id_fkey" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "workspace_intelligence"("tenant_id", "project_id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
