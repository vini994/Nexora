BEGIN;

-- CreateEnum
CREATE TYPE "ProjectPlanVersionStatus" AS ENUM ('QUEUED', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "project_plans" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "submission" JSONB NOT NULL,
    "current_version" INTEGER NOT NULL DEFAULT 1,
    "applied_version" INTEGER,
    "result" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_plan_versions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "status" "ProjectPlanVersionStatus" NOT NULL DEFAULT 'QUEUED',
    "content" JSONB,
    "evidence" JSONB,
    "analysis" JSONB,
    "failure_code" VARCHAR(48),
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "approval_hash" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_plan_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_plans_tenant_id_requester_id_created_at_idx" ON "project_plans"("tenant_id", "requester_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_plans_tenant_id_id_key" ON "project_plans"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_plan_versions_tenant_id_plan_id_version_key" ON "project_plan_versions"("tenant_id", "plan_id", "version");

-- AddForeignKey
ALTER TABLE "project_plans" ADD CONSTRAINT "project_plans_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_plan_versions" ADD CONSTRAINT "project_plan_versions_tenant_id_plan_id_fkey" FOREIGN KEY ("tenant_id", "plan_id") REFERENCES "project_plans"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
