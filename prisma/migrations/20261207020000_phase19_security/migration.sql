BEGIN;

-- CreateEnum
CREATE TYPE "IdentityChallengeKind" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD', 'INVITE');

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "deleted_document_retention_days" INTEGER,
ADD COLUMN     "deletion_scheduled_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email_verified_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "scanned_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tenant_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_credentials" (
    "digest" CHAR(64) NOT NULL,
    "session_id" UUID NOT NULL,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "refresh_credentials_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "identity_challenges" (
    "digest" CHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" "IdentityChallengeKind" NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "tenant_id" UUID,
    "issued_by" UUID,
    "role" "RoleCode",
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "identity_challenges_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "oauth_attempts" (
    "digest" CHAR(64) NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),

    CONSTRAINT "oauth_attempts_pkey" PRIMARY KEY ("digest")
);

-- CreateIndex
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "auth_sessions_tenant_id_user_id_idx" ON "auth_sessions"("tenant_id", "user_id");

-- CreateIndex
CREATE INDEX "refresh_credentials_session_id_idx" ON "refresh_credentials"("session_id");

-- CreateIndex
CREATE INDEX "identity_challenges_email_kind_expires_at_idx" ON "identity_challenges"("email", "kind", "expires_at");

-- CreateIndex
CREATE INDEX "identity_challenges_tenant_id_idx" ON "identity_challenges"("tenant_id");

-- CreateIndex
CREATE INDEX "oauth_attempts_tenant_id_expires_at_idx" ON "oauth_attempts"("tenant_id", "expires_at");

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_credentials" ADD CONSTRAINT "refresh_credentials_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_challenges" ADD CONSTRAINT "identity_challenges_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oauth_attempts" ADD CONSTRAINT "oauth_attempts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant relationship protection augments Prisma's existing single-column referential actions.
CREATE UNIQUE INDEX "tasks_security_tenant_id_key" ON "tasks" ("tenant_id","id");
CREATE UNIQUE INDEX "tasks_security_parent_key" ON "tasks" ("tenant_id","project_id","id");
CREATE UNIQUE INDEX "documents_security_tenant_id_key" ON "documents" ("tenant_id","id");
CREATE UNIQUE INDEX "meetings_security_tenant_id_key" ON "meetings" ("tenant_id","id");
CREATE UNIQUE INDEX "transcripts_security_tenant_id_key" ON "transcripts" ("tenant_id","id");
CREATE UNIQUE INDEX "transcripts_security_identity_key" ON "transcripts" ("tenant_id","meeting_id","id");
CREATE UNIQUE INDEX "integrations_security_tenant_id_key" ON "integrations" ("tenant_id","id");
CREATE UNIQUE INDEX "agent_runs_security_tenant_id_key" ON "agent_runs" ("tenant_id","id");
CREATE UNIQUE INDEX "agent_actions_security_identity_key" ON "agent_actions" ("tenant_id","agent_run_id","id");

ALTER TABLE "tasks" ADD CONSTRAINT "security_task_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "tasks" ADD CONSTRAINT "security_task_parent" FOREIGN KEY ("tenant_id","project_id","parent_task_id") REFERENCES "tasks" ("tenant_id","project_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "task_dependencies" ADD CONSTRAINT "security_dependency_source" FOREIGN KEY ("tenant_id","source_task_id") REFERENCES "tasks" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "task_dependencies" ADD CONSTRAINT "security_dependency_target" FOREIGN KEY ("tenant_id","target_task_id") REFERENCES "tasks" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "documents" ADD CONSTRAINT "security_document_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "document_chunks" ADD CONSTRAINT "security_chunk_document" FOREIGN KEY ("tenant_id","document_id") REFERENCES "documents" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meetings" ADD CONSTRAINT "security_meeting_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "transcripts" ADD CONSTRAINT "security_transcript_meeting" FOREIGN KEY ("tenant_id","meeting_id") REFERENCES "meetings" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meetings" ADD CONSTRAINT "security_meeting_transcript" FOREIGN KEY ("tenant_id","id","transcript_id") REFERENCES "transcripts" ("tenant_id","meeting_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "transcript_segments" ADD CONSTRAINT "security_segment_transcript" FOREIGN KEY ("tenant_id","transcript_id") REFERENCES "transcripts" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meeting_decisions" ADD CONSTRAINT "security_meeting_decision" FOREIGN KEY ("tenant_id","meeting_id") REFERENCES "meetings" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meeting_risks" ADD CONSTRAINT "security_meeting_risk" FOREIGN KEY ("tenant_id","meeting_id") REFERENCES "meetings" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meeting_action_items" ADD CONSTRAINT "security_meeting_action" FOREIGN KEY ("tenant_id","meeting_id") REFERENCES "meetings" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "meeting_action_items" ADD CONSTRAINT "security_action_task" FOREIGN KEY ("tenant_id","task_id") REFERENCES "tasks" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "decisions" ADD CONSTRAINT "security_decision_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "project_risk_analyses" ADD CONSTRAINT "security_risk_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "calendar_events" ADD CONSTRAINT "security_calendar_integration" FOREIGN KEY ("tenant_id","integration_id") REFERENCES "integrations" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "integration_webhook_deliveries" ADD CONSTRAINT "security_webhook_integration" FOREIGN KEY ("tenant_id","integration_id") REFERENCES "integrations" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_runs" ADD CONSTRAINT "security_agent_project" FOREIGN KEY ("tenant_id","project_id") REFERENCES "projects" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_actions" ADD CONSTRAINT "security_action_run" FOREIGN KEY ("tenant_id","agent_run_id") REFERENCES "agent_runs" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_approvals" ADD CONSTRAINT "security_approval_run" FOREIGN KEY ("tenant_id","agent_run_id") REFERENCES "agent_runs" ("tenant_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_approvals" ADD CONSTRAINT "security_approval_action" FOREIGN KEY ("tenant_id","agent_run_id","action_id") REFERENCES "agent_actions" ("tenant_id","agent_run_id","id") DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "tenants" ADD CONSTRAINT "security_retention_range" CHECK ("deleted_document_retention_days" IS NULL OR "deleted_document_retention_days" BETWEEN 7 AND 3650);

-- Prevent updates to audit entries. Existing foreign keys may null removed subject references.
CREATE FUNCTION nexora_restrict_audit_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1
    AND (NEW.tenant_id IS NULL OR NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id)
    AND (NEW.actor_user_id IS NULL OR NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id)
    AND (to_jsonb(NEW) - 'tenant_id' - 'actor_user_id') = (to_jsonb(OLD) - 'tenant_id' - 'actor_user_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Audit log entries are immutable' USING ERRCODE='42501';
END;
$$;

CREATE TRIGGER nexora_audit_immutable
BEFORE UPDATE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION nexora_restrict_audit_update();
COMMIT;
