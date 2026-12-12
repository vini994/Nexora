ALTER TABLE "comments" ADD COLUMN "parent_id" UUID;
CREATE UNIQUE INDEX "comments_thread_target_key" ON "comments" ("tenant_id", "entity_type", "entity_id", "id");
ALTER TABLE "comments" ADD CONSTRAINT "comments_thread_target_fkey"
  FOREIGN KEY ("tenant_id", "entity_type", "entity_id", "parent_id")
  REFERENCES "comments" ("tenant_id", "entity_type", "entity_id", "id")
  ON DELETE NO ACTION ON UPDATE NO ACTION;
CREATE INDEX "comments_thread_parent_idx" ON "comments" ("tenant_id", "entity_type", "entity_id", "parent_id");

CREATE TABLE "comment_reactions" (
  "comment_id" UUID NOT NULL REFERENCES "comments" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "emoji" VARCHAR(16) NOT NULL,
  CONSTRAINT "comment_reactions_pkey" PRIMARY KEY ("comment_id", "user_id", "emoji")
);
CREATE INDEX "comment_reactions_user_id_idx" ON "comment_reactions" ("user_id");

ALTER TABLE "meetings"
  ADD COLUMN "summary" TEXT,
  ADD COLUMN "recording_upload_id" UUID,
  ADD COLUMN "recording_upload_size" INTEGER,
  ADD COLUMN "recording_upload_mime" VARCHAR(64),
  ADD COLUMN "recording_upload_expires_at" TIMESTAMP(3),
  ADD COLUMN "recording_event_id" UUID,
  ADD COLUMN "recording_verified_at" TIMESTAMP(3);
