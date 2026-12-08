-- psql -v ON_ERROR_STOP=1 -f docs/development/phase-14-relationships.sql
BEGIN READ ONLY;
DO $audit$
DECLARE edge record;
        mismatches bigint;
        violations bigint := 0;
        checked integer := 0;
BEGIN
  -- Discover single-column FKs where both sides carry a tenant ID.
  FOR edge IN
    SELECT c.conname, c.conrelid::regclass child_table, c.confrelid::regclass parent_table,
           k.attname child_key, pk.attname parent_key
      FROM pg_constraint c
      JOIN pg_attribute k ON k.attrelid=c.conrelid AND k.attnum=c.conkey[1]
      JOIN pg_attribute pk ON pk.attrelid=c.confrelid AND pk.attnum=c.confkey[1]
     WHERE c.contype='f' AND cardinality(c.conkey)=1 AND c.connamespace='public'::regnamespace
       AND EXISTS (SELECT FROM pg_attribute WHERE attrelid=c.conrelid AND attname='tenant_id' AND NOT attisdropped)
       AND EXISTS (SELECT FROM pg_attribute WHERE attrelid=c.confrelid AND attname='tenant_id' AND NOT attisdropped)
  LOOP
    EXECUTE format('SELECT count(*) FROM %s a JOIN %s b ON a.%I=b.%I WHERE a.tenant_id IS DISTINCT FROM b.tenant_id',
                   edge.child_table, edge.parent_table, edge.child_key, edge.parent_key) INTO mismatches;
    checked := checked + 1;
    IF mismatches > 0 THEN
      RAISE WARNING '% has % inconsistent rows', edge.conname, mismatches;
      violations := violations + mismatches;
    END IF;
  END LOOP;
  SELECT count(*) INTO mismatches FROM task_dependencies d
    JOIN tasks a ON a.id=d.source_task_id JOIN tasks b ON b.id=d.target_task_id
    WHERE a.project_id<>b.project_id OR a.id=b.id;
  violations := violations + mismatches;
  SELECT count(*) INTO mismatches FROM tasks a JOIN tasks b ON a.parent_task_id=b.id
    WHERE a.project_id<>b.project_id;
  violations := violations + mismatches;
  SELECT count(*) INTO mismatches FROM agent_approvals p JOIN agent_actions a ON p.action_id=a.id
    WHERE p.agent_run_id<>a.agent_run_id;
  violations := violations + mismatches;
  RAISE NOTICE 'Audited % foreign keys and 3 semantic relationships. Inconsistent references = %', checked, violations;
  IF violations<>0 THEN RAISE EXCEPTION 'Relationship audit failed'; END IF;
END
$audit$;
COMMIT;
