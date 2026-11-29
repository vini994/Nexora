-- CreateEnum
CREATE TYPE "CommentEntityType" AS ENUM ('TASK', 'PROJECT', 'MEETING', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "ActivityActorType" AS ENUM ('USER', 'AGENT', 'SYSTEM', 'INTEGRATION');

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "entity_type" "CommentEntityType" NOT NULL,
    "entity_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "actor_type" "ActivityActorType" NOT NULL DEFAULT 'USER',
    "actor_id" UUID NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "entity_type" VARCHAR(64) NOT NULL,
    "entity_id" UUID NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comments_tenant_id_entity_type_entity_id_created_at_idx" ON "comments"("tenant_id", "entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_tenant_id_author_id_created_at_idx" ON "comments"("tenant_id", "author_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_tenant_id_created_at_idx" ON "comments"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "activities_tenant_id_entity_type_entity_id_created_at_idx" ON "activities"("tenant_id", "entity_type", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "activities_tenant_id_actor_type_actor_id_created_at_idx" ON "activities"("tenant_id", "actor_type", "actor_id", "created_at");

-- CreateIndex
CREATE INDEX "activities_tenant_id_created_at_idx" ON "activities"("tenant_id", "created_at");

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
