# Database Migrations & Pooling

## Connection Pooling

Configure PostgreSQL connection pooling via `DATABASE_URL` query parameters:

```text
postgresql://nexora:nexora_dev_password@localhost:5432/nexora?schema=public&connection_limit=10&pool_timeout=10
```

## Migration Commands

```bash
# Create and apply a new migration in development
pnpm prisma:migrate:dev -- --name <migration_name>

# Apply pending migrations in staging/production
pnpm prisma:migrate:deploy

# Check migration status
pnpm prisma:migrate:status

# Regenerate Prisma Client after schema changes
pnpm prisma:generate
```

Phase 14 adds the schema objects missing after Phase 7. For installations previously managed by `db push` or manual DDL, compare the actual catalog to the migration in a restored copy before baselining. A clean migration chain and a manually modified database can have different histories. Preserve the SQL-managed HNSW and text search indexes.
