BEGIN;
ALTER TABLE "tasks" ADD COLUMN "is_milestone" BOOLEAN NOT NULL DEFAULT false;

UPDATE "tasks" t SET "is_milestone"=true
FROM "project_plans" p
CROSS JOIN LATERAL jsonb_each_text(
  CASE WHEN jsonb_typeof(p.result->'milestoneTaskIds')='object'
       THEN p.result->'milestoneTaskIds' ELSE '{}'::jsonb END
) AS m(key,id)
WHERE p.applied_version IS NOT NULL AND t.tenant_id=p.tenant_id
  AND t.project_id::text=p.result->>'projectId' AND t.id::text=m.id;

CREATE INDEX "tasks_tenant_id_assignee_id_created_at_id_idx"
  ON "tasks" ("tenant_id","assignee_id","created_at","id");
CREATE INDEX "project_risk_analyses_tenant_id_project_id_analyzed_at_id_idx"
  ON "project_risk_analyses" ("tenant_id","project_id","analyzed_at","id");
COMMIT;
