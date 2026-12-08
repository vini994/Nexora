-- Keep substring matching semantics so punctuation and infix queries still work.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS tasks_search_title_trgm_idx ON tasks USING gin (title gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS tasks_search_description_trgm_idx ON tasks USING gin (description gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS comments_search_content_trgm_idx ON comments USING gin (content gin_trgm_ops) WHERE deleted_at IS NULL;
