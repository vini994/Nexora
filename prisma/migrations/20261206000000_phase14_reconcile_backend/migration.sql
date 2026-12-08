-- Reconcile the Phase 7 migration baseline with the existing backend schema.

BEGIN;

ALTER TYPE "MeetingStatus" ADD VALUE 'PROCESSING' BEFORE 'CANCELLED';

ALTER TYPE "MeetingStatus" ADD VALUE 'PROCESSED' BEFORE 'CANCELLED';

ALTER TYPE "MeetingStatus" ADD VALUE 'FAILED' BEFORE 'CANCELLED';

CREATE TYPE "TranscriptStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

CREATE TYPE "ActionItemStatus" AS ENUM ('PENDING', 'CONVERTED', 'DISMISSED');

CREATE TYPE "RiskSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TYPE "IntegrationProvider" AS ENUM ('GITHUB', 'GOOGLE_CALENDAR');

CREATE TYPE "IntegrationStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'ERROR', 'SYNCING');

CREATE TYPE "AgentRunStatus" AS ENUM ('QUEUED', 'PLANNING', 'WAITING_FOR_APPROVAL', 'EXECUTING', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED');

CREATE TYPE "AgentActionStatus" AS ENUM ('PENDING', 'WAITING_APPROVAL', 'APPROVED', 'REJECTED', 'EXECUTING', 'COMPLETED', 'FAILED', 'SKIPPED');

CREATE TYPE "ToolRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TYPE "AgentApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'EXECUTED');

CREATE TYPE "NotificationType" AS ENUM ('TASK_ASSIGNED', 'TASK_OVERDUE', 'TASK_BLOCKED', 'MENTION', 'MEETING_ACTION_ITEM', 'APPROVAL_REQUESTED', 'AGENT_COMPLETED', 'INTEGRATION_ERROR', 'PROJECT_RISK');

CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL');

CREATE TYPE "DigestFrequency" AS ENUM ('DAILY', 'WEEKLY', 'NEVER');

ALTER TABLE "meetings" ADD COLUMN "scheduled_at" TIMESTAMP(3);

ALTER TABLE "meetings" ADD COLUMN "duration_seconds" INTEGER;

ALTER TABLE "meetings" ADD COLUMN "recording_url" VARCHAR(1024);

ALTER TABLE "meetings" ADD COLUMN "transcript_id" UUID;

ALTER TABLE "meetings" ADD COLUMN "error_reason" TEXT;

CREATE TABLE "transcripts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "provider" VARCHAR(64) NOT NULL DEFAULT 'default',
    "raw_text" TEXT,
    "language" VARCHAR(16) DEFAULT 'en',
    "duration_seconds" INTEGER,
    "word_count" INTEGER,
    "status" "TranscriptStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transcripts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "transcript_segments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "transcript_id" UUID NOT NULL,
    "segment_index" INTEGER NOT NULL,
    "speaker" VARCHAR(128),
    "start_time" DOUBLE PRECISION NOT NULL,
    "end_time" DOUBLE PRECISION NOT NULL,
    "text" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "meeting_decisions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "context" TEXT,
    "confidence" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_decisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "meeting_action_items" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "owner_name" VARCHAR(128),
    "owner_id" UUID,
    "deadline" TIMESTAMP(3),
    "status" "ActionItemStatus" NOT NULL DEFAULT 'PENDING',
    "task_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_action_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "meeting_risks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "severity" "RiskSeverity" NOT NULL DEFAULT 'MEDIUM',
    "mitigation" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_risks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "integrations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'CONNECTED',
    "external_account_id" VARCHAR(255),
    "encrypted_credentials" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "integration_webhook_deliveries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "integration_id" UUID,
    "provider" "IntegrationProvider" NOT NULL,
    "delivery_id" VARCHAR(128) NOT NULL,
    "event_type" VARCHAR(128) NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PROCESSED',
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "integration_webhook_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "calendar_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "external_id" VARCHAR(255) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "location" VARCHAR(255),
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'confirmed',
    "attendees" JSONB DEFAULT '[]',
    "metadata" JSONB DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ai_usage_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID,
    "request_id" VARCHAR(128),
    "provider" VARCHAR(64) NOT NULL,
    "model" VARCHAR(128) NOT NULL,
    "operation" VARCHAR(64) NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "metadata" JSONB DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tenant_ai_budgets" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "monthly_token_budget" BIGINT NOT NULL DEFAULT 1000000,
    "monthly_cost_budget" DECIMAL(10,2) NOT NULL DEFAULT 50.00,
    "current_month_tokens" BIGINT NOT NULL DEFAULT 0,
    "current_month_cost" DECIMAL(10,4) NOT NULL DEFAULT 0.00,
    "reset_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hard_limit_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenant_ai_budgets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "project_risk_analyses" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "overall_score" DOUBLE PRECISION NOT NULL,
    "overall_severity" VARCHAR(32) NOT NULL,
    "signals" JSONB NOT NULL,
    "risks" JSONB NOT NULL,
    "recommended_action" TEXT,
    "analyzed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "analyzed_by" UUID,

    CONSTRAINT "project_risk_analyses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_runs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" UUID,
    "title" VARCHAR(255) NOT NULL,
    "prompt" TEXT NOT NULL,
    "status" "AgentRunStatus" NOT NULL DEFAULT 'QUEUED',
    "plan" JSONB,
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "total_steps" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "estimated_cost" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "error" TEXT,
    "metadata" JSONB DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_actions" (
    "id" UUID NOT NULL,
    "agent_run_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "step_index" INTEGER NOT NULL,
    "tool_name" VARCHAR(128) NOT NULL,
    "input" JSONB NOT NULL,
    "output" JSONB,
    "status" "AgentActionStatus" NOT NULL DEFAULT 'PENDING',
    "risk_level" "ToolRiskLevel" NOT NULL DEFAULT 'LOW',
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "error" TEXT,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_actions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "agent_approvals" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "agent_run_id" UUID NOT NULL,
    "action_id" UUID,
    "tool_name" VARCHAR(128) NOT NULL,
    "input" JSONB NOT NULL,
    "input_hash" VARCHAR(64) NOT NULL,
    "risk_level" "ToolRiskLevel" NOT NULL,
    "status" "AgentApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_by" UUID,
    "approved_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "rejection_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "agent_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "body" TEXT NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" VARCHAR(128) NOT NULL,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "email_enabled" BOOLEAN NOT NULL DEFAULT true,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "digest_frequency" "DigestFrequency" NOT NULL DEFAULT 'DAILY',
    "muted_types" "NotificationType"[] DEFAULT ARRAY[]::"NotificationType"[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_rules" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "trigger" VARCHAR(64) NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '{}',
    "action" VARCHAR(64) NOT NULL,
    "actionConfig" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_rules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "recipient" VARCHAR(255) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sent_at" TIMESTAMP(3),
    "idempotency_key" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "meetings_transcript_id_key" ON "meetings"("transcript_id");

CREATE UNIQUE INDEX "transcripts_meeting_id_key" ON "transcripts"("meeting_id");

CREATE INDEX "transcripts_tenant_id_meeting_id_idx" ON "transcripts"("tenant_id", "meeting_id");

CREATE INDEX "transcript_segments_tenant_id_transcript_id_segment_index_idx" ON "transcript_segments"("tenant_id", "transcript_id", "segment_index");

CREATE INDEX "meeting_decisions_tenant_id_meeting_id_idx" ON "meeting_decisions"("tenant_id", "meeting_id");

CREATE UNIQUE INDEX "meeting_action_items_task_id_key" ON "meeting_action_items"("task_id");

CREATE INDEX "meeting_action_items_tenant_id_meeting_id_status_idx" ON "meeting_action_items"("tenant_id", "meeting_id", "status");

CREATE INDEX "meeting_risks_tenant_id_meeting_id_severity_idx" ON "meeting_risks"("tenant_id", "meeting_id", "severity");

CREATE INDEX "integrations_tenant_id_provider_idx" ON "integrations"("tenant_id", "provider");

CREATE INDEX "integrations_tenant_id_status_idx" ON "integrations"("tenant_id", "status");

CREATE UNIQUE INDEX "integrations_tenant_id_provider_external_account_id_key" ON "integrations"("tenant_id", "provider", "external_account_id");

CREATE INDEX "integration_webhook_deliveries_tenant_id_provider_event_typ_idx" ON "integration_webhook_deliveries"("tenant_id", "provider", "event_type");

CREATE UNIQUE INDEX "integration_webhook_deliveries_provider_delivery_id_key" ON "integration_webhook_deliveries"("provider", "delivery_id");

CREATE INDEX "calendar_events_tenant_id_start_time_idx" ON "calendar_events"("tenant_id", "start_time");

CREATE UNIQUE INDEX "calendar_events_integration_id_external_id_key" ON "calendar_events"("integration_id", "external_id");

CREATE INDEX "ai_usage_records_tenant_id_created_at_idx" ON "ai_usage_records"("tenant_id", "created_at");

CREATE INDEX "ai_usage_records_tenant_id_provider_model_idx" ON "ai_usage_records"("tenant_id", "provider", "model");

CREATE INDEX "ai_usage_records_request_id_idx" ON "ai_usage_records"("request_id");

CREATE UNIQUE INDEX "tenant_ai_budgets_tenant_id_key" ON "tenant_ai_budgets"("tenant_id");

CREATE INDEX "tenant_ai_budgets_tenant_id_idx" ON "tenant_ai_budgets"("tenant_id");

CREATE INDEX "project_risk_analyses_tenant_id_project_id_analyzed_at_idx" ON "project_risk_analyses"("tenant_id", "project_id", "analyzed_at");

CREATE INDEX "agent_runs_tenant_id_status_idx" ON "agent_runs"("tenant_id", "status");

CREATE INDEX "agent_runs_tenant_id_user_id_created_at_idx" ON "agent_runs"("tenant_id", "user_id", "created_at");

CREATE INDEX "agent_runs_tenant_id_project_id_idx" ON "agent_runs"("tenant_id", "project_id");

CREATE INDEX "agent_actions_tenant_id_idempotency_key_idx" ON "agent_actions"("tenant_id", "idempotency_key");

CREATE INDEX "agent_actions_agent_run_id_step_index_idx" ON "agent_actions"("agent_run_id", "step_index");

CREATE INDEX "agent_actions_tenant_id_status_idx" ON "agent_actions"("tenant_id", "status");

CREATE INDEX "agent_approvals_tenant_id_status_idx" ON "agent_approvals"("tenant_id", "status");

CREATE INDEX "agent_approvals_agent_run_id_idx" ON "agent_approvals"("agent_run_id");

CREATE INDEX "agent_approvals_expires_at_idx" ON "agent_approvals"("expires_at");

CREATE INDEX "notifications_tenant_id_user_id_read_at_idx" ON "notifications"("tenant_id", "user_id", "read_at");

CREATE INDEX "notifications_tenant_id_created_at_idx" ON "notifications"("tenant_id", "created_at");

CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

CREATE INDEX "notification_preferences_tenant_id_idx" ON "notification_preferences"("tenant_id");

CREATE UNIQUE INDEX "notification_preferences_tenant_id_user_id_key" ON "notification_preferences"("tenant_id", "user_id");

CREATE INDEX "automation_rules_tenant_id_trigger_enabled_idx" ON "automation_rules"("tenant_id", "trigger", "enabled");

CREATE UNIQUE INDEX "notification_deliveries_idempotency_key_key" ON "notification_deliveries"("idempotency_key");

CREATE INDEX "notification_deliveries_tenant_id_status_idx" ON "notification_deliveries"("tenant_id", "status");

CREATE INDEX "notification_deliveries_notification_id_idx" ON "notification_deliveries"("notification_id");

ALTER TABLE "meetings" ADD CONSTRAINT "meetings_transcript_id_fkey" FOREIGN KEY ("transcript_id") REFERENCES "transcripts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transcripts" ADD CONSTRAINT "transcripts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_transcript_id_fkey" FOREIGN KEY ("transcript_id") REFERENCES "transcripts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_decisions" ADD CONSTRAINT "meeting_decisions_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "meeting_action_items" ADD CONSTRAINT "meeting_action_items_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "meeting_risks" ADD CONSTRAINT "meeting_risks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meeting_risks" ADD CONSTRAINT "meeting_risks_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meetings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "integrations" ADD CONSTRAINT "integrations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "integration_webhook_deliveries" ADD CONSTRAINT "integration_webhook_deliveries_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_usage_records" ADD CONSTRAINT "ai_usage_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_usage_records" ADD CONSTRAINT "ai_usage_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "tenant_ai_budgets" ADD CONSTRAINT "tenant_ai_budgets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "project_risk_analyses" ADD CONSTRAINT "project_risk_analyses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "project_risk_analyses" ADD CONSTRAINT "project_risk_analyses_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_agent_run_id_fkey" FOREIGN KEY ("agent_run_id") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "agent_approvals" ADD CONSTRAINT "agent_approvals_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_approvals" ADD CONSTRAINT "agent_approvals_agent_run_id_fkey" FOREIGN KEY ("agent_run_id") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "agent_approvals" ADD CONSTRAINT "agent_approvals_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_rules" ADD CONSTRAINT "automation_rules_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_rules" ADD CONSTRAINT "automation_rules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Earlier producers wrote a serialized object inside the JSONB column.
UPDATE outbox_events SET payload = (payload #>> '{}')::jsonb
WHERE published_at IS NULL AND jsonb_typeof(payload) = 'string'
  AND (payload #>> '{}') IS JSON OBJECT;

COMMIT;
