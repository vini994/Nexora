-- CreateExtension
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DecisionStatus" AS ENUM ('PROPOSED', 'ACCEPTED', 'SUPERSEDED', 'REJECTED');

-- AlterTable
ALTER TABLE "document_chunks" ADD COLUMN     "embedding_vector" vector(1536);

-- CreateTable
CREATE TABLE "meetings" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "project_id" UUID,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "status" "MeetingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "meetings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "project_id" UUID,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,
    "status" "DecisionStatus" NOT NULL DEFAULT 'PROPOSED',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "meetings_tenant_id_project_id_status_idx" ON "meetings"("tenant_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "meetings_tenant_id_created_at_idx" ON "meetings"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "decisions_tenant_id_project_id_status_idx" ON "decisions"("tenant_id", "project_id", "status");

-- CreateIndex
CREATE INDEX "decisions_tenant_id_created_at_idx" ON "decisions"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Vector HNSW Index
CREATE INDEX IF NOT EXISTS "document_chunks_embedding_vector_hnsw_idx" ON "document_chunks" USING hnsw ("embedding_vector" vector_cosine_ops);

-- Full-Text Search GIN Indexes
CREATE INDEX IF NOT EXISTS "document_chunks_content_tsv_idx" ON "document_chunks" USING gin (to_tsvector('english', "content"));
CREATE INDEX IF NOT EXISTS "tasks_search_tsv_idx" ON "tasks" USING gin (to_tsvector('english', "title" || ' ' || coalesce("description", '')));
CREATE INDEX IF NOT EXISTS "projects_search_tsv_idx" ON "projects" USING gin (to_tsvector('english', "name" || ' ' || coalesce("description", '')));
CREATE INDEX IF NOT EXISTS "comments_search_tsv_idx" ON "comments" USING gin (to_tsvector('english', "content"));
CREATE INDEX IF NOT EXISTS "meetings_search_tsv_idx" ON "meetings" USING gin (to_tsvector('english', "title" || ' ' || coalesce("description", '')));
CREATE INDEX IF NOT EXISTS "decisions_search_tsv_idx" ON "decisions" USING gin (to_tsvector('english', "title" || ' ' || "description"));
