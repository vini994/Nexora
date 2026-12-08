-- CreateEnum
CREATE TYPE "BillingPlan" AS ENUM ('FREE', 'PRO', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "BillingStatus" AS ENUM ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE', 'UNPAID', 'PAUSED', 'CANCELED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'BILLING_UPDATE';

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "storage_quota_released_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "billing_accounts" (
    "tenant_id" UUID NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "customer_id" VARCHAR(128),
    "subscription_id" VARCHAR(128),
    "plan" "BillingPlan" NOT NULL DEFAULT 'FREE',
    "status" "BillingStatus" NOT NULL DEFAULT 'CANCELED',
    "period_start" TIMESTAMP(3),
    "period_end" TIMESTAMP(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "grace_plan" "BillingPlan",
    "grace_ends_at" TIMESTAMP(3),
    "grace_notified_at" TIMESTAMP(3),
    "checkout_key" UUID,
    "checkout_plan" "BillingPlan",
    "checkout_expires_at" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_accounts_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "billing_receipts" (
    "provider" VARCHAR(16) NOT NULL,
    "event_id" VARCHAR(128) NOT NULL,
    "tenant_id" UUID NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_at" TIMESTAMP(3),

    CONSTRAINT "billing_receipts_pkey" PRIMARY KEY ("provider","event_id")
);

-- CreateTable
CREATE TABLE "ai_quota_reservations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "tokens" INTEGER NOT NULL,
    "estimated_cost" DECIMAL(16,6) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_quota_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_provider_customer_id_key" ON "billing_accounts"("provider", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_provider_subscription_id_key" ON "billing_accounts"("provider", "subscription_id");

-- CreateIndex
CREATE INDEX "billing_receipts_tenant_id_received_at_idx" ON "billing_receipts"("tenant_id", "received_at");

-- CreateIndex
CREATE INDEX "ai_quota_reservations_tenant_id_created_at_idx" ON "ai_quota_reservations"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_runs_tenant_id_created_at_idx" ON "agent_runs"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_receipts" ADD CONSTRAINT "billing_receipts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_quota_reservations" ADD CONSTRAINT "ai_quota_reservations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_account_provider_check"
CHECK ("provider" IN ('local', 'stripe'));
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_account_subscription_customer_check"
CHECK ("subscription_id" IS NULL OR "customer_id" IS NOT NULL);
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_account_checkout_check"
CHECK (num_nonnulls("checkout_key", "checkout_plan", "checkout_expires_at") IN (0, 3)
  AND ("checkout_plan" IS NULL OR "checkout_plan" <> 'FREE'));
ALTER TABLE "ai_quota_reservations" ADD CONSTRAINT "ai_quota_reservation_positive_check"
CHECK ("tokens" > 0 AND "estimated_cost" >= 0);
