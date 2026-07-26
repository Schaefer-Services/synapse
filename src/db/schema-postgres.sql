-- =====================================================================
-- Synapse Memory API – PostgreSQL Schema
-- =====================================================================
-- This is the PostgreSQL equivalent of the former SQLite schema
-- (src/db/schema.sql) plus the runtime migrations that were previously
-- applied by src/db/index.ts on startup.
--
-- It is consumed in two places:
--   1. scripts/migrate-to-postgres.ts  — runs this on first migration
--      so the target tables exist before the data import.
--   2. (future) src/db/index.ts        — once rewritten to use `pg`,
--      it will run this on every startup (CREATE TABLE IF NOT EXISTS
--      makes it safe and idempotent).
--
-- Differences from the SQLite schema:
--   • INTEGER epoch timestamps → BIGINT (same on-disk width, clearer intent)
--   • AUTOINCREMENT PKs        → BIGSERIAL (Postgres equivalent)
--   • memories.tags TEXT       → JSONB  (queryable, indexed)
--   • memories_fts (FTS5)      → memories.search_vector tsvector +
--                                 GIN index. Populated by trigger
--                                 or by the migration script.
--   • chat_files.file_data BLOB→ BYTEA
--   • memory_embeddings.embedding BLOB → BYTEA
--   • BOOLEAN columns (is_admin, disabled, enabled, online) kept as
--     INTEGER for drop-in compatibility with the existing TS code,
--     which still does `row.is_admin === 1`.
-- =====================================================================

-- ===== Users ========================================================
CREATE TABLE IF NOT EXISTS users (
  id            TEXT    PRIMARY KEY,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  display_name  TEXT,
  created_at    BIGINT  NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  disabled      INTEGER NOT NULL DEFAULT 0,
  token_version INTEGER NOT NULL DEFAULT 0
);

-- ===== Minds ========================================================
CREATE TABLE IF NOT EXISTS minds (
  id            TEXT    PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  description   TEXT,
  mind_key      TEXT    NOT NULL UNIQUE,
  created_at    BIGINT  NOT NULL,
  last_access   BIGINT
);
CREATE INDEX IF NOT EXISTS idx_minds_user          ON minds(user_id);
CREATE INDEX IF NOT EXISTS idx_minds_key           ON minds(mind_key);
CREATE INDEX IF NOT EXISTS idx_minds_user_created  ON minds(user_id, created_at DESC);

-- ===== Memories =====================================================
CREATE TABLE IF NOT EXISTS memories (
  id            TEXT    PRIMARY KEY,
  mind_id       TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  category      TEXT    NOT NULL,
  key           TEXT,
  content       TEXT    NOT NULL,
  tags          JSONB   DEFAULT '[]'::jsonb,
  priority      TEXT    NOT NULL DEFAULT 'normal',
  created_at    BIGINT  NOT NULL,
  updated_at    BIGINT  NOT NULL,
  expires_at    BIGINT,
  source        TEXT    NOT NULL DEFAULT 'agent',
  confidence    REAL    NOT NULL DEFAULT 1.0,
  verified_at   BIGINT,
  verified_by   TEXT,
  search_vector tsvector,
  UNIQUE(mind_id, key)
);
CREATE INDEX IF NOT EXISTS idx_memories_mind                ON memories(mind_id);
CREATE INDEX IF NOT EXISTS idx_memories_category            ON memories(mind_id, category);
CREATE INDEX IF NOT EXISTS idx_memories_priority            ON memories(mind_id, priority);
CREATE INDEX IF NOT EXISTS idx_memories_unverified          ON memories(mind_id, verified_at) WHERE verified_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_memories_source              ON memories(mind_id, source);
CREATE INDEX IF NOT EXISTS idx_memories_mind_updated        ON memories(mind_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_unverified_updated  ON memories(mind_id, verified_at, updated_at DESC) WHERE verified_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_memories_mind_key_updated    ON memories(mind_id, key, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_memories_search              ON memories USING gin(search_vector);
-- E3-1: GIN index on tags for @> containment queries (listMemories tag filter).
-- jsonb_path_ops is smaller and faster for @> than the default gin_ops.
CREATE INDEX IF NOT EXISTS idx_memories_tags              ON memories USING gin(tags jsonb_path_ops);
-- E2-13: Support compact/cleanup and health check queries on expires_at
CREATE INDEX IF NOT EXISTS idx_memories_expires            ON memories(expires_at) WHERE expires_at IS NOT NULL;
-- Expression index for recallAsPrompt's ORDER BY clause. Without this,
-- PostgreSQL does a Seq Scan + Sort on every /memory/recall call.
-- The expression must be wrapped in parentheses for PostgreSQL to accept it.
CREATE INDEX IF NOT EXISTS idx_memories_recall_sort
  ON memories (mind_id,
    (CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 ELSE 2 END),
    updated_at DESC);

-- Keep search_vector in sync on INSERT/UPDATE.
-- The migration script also does a one-shot rebuild after import.
CREATE OR REPLACE FUNCTION memories_tsv_trigger() RETURNS trigger AS $$
BEGIN
  NEW.search_vector :=
    to_tsvector('simple',
      COALESCE(NEW.content, '') || ' ' ||
      COALESCE(NEW.tags::text, ''));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

DROP TRIGGER IF EXISTS memories_tsv_trigger ON memories;
CREATE TRIGGER memories_tsv_trigger
  BEFORE INSERT OR UPDATE ON memories
  FOR EACH ROW EXECUTE FUNCTION memories_tsv_trigger();

-- ===== Chat messages ================================================
CREATE TABLE IF NOT EXISTS chat_messages (
  id            BIGSERIAL PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT    NOT NULL,
  content       TEXT    NOT NULL,
  created_at    BIGINT  NOT NULL,
  read_at       BIGINT,
  reply_to_id   BIGINT  REFERENCES chat_messages(id) ON DELETE SET NULL,
  sender_name   TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_user        ON chat_messages(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_unread      ON chat_messages(user_id, read_at) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_chat_reply_to    ON chat_messages(reply_to_id);

-- ===== Chat file attachments ========================================
CREATE TABLE IF NOT EXISTS chat_files (
  id            BIGSERIAL PRIMARY KEY,
  message_id    BIGINT  NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  filename      TEXT    NOT NULL,
  mime_type     TEXT    DEFAULT 'application/octet-stream',
  file_size     BIGINT  NOT NULL,
  file_data     BYTEA   NOT NULL,
  created_at    BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_files_msg   ON chat_files(message_id);

-- ===== Push subscriptions ===========================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id            BIGSERIAL PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint      TEXT    NOT NULL,
  keys_p256dh   TEXT    NOT NULL,
  keys_auth     TEXT    NOT NULL,
  created_at    BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user         ON push_subscriptions(user_id);

-- ===== Password resets ==============================================
CREATE TABLE IF NOT EXISTS password_resets (
  id            BIGSERIAL PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token         TEXT    NOT NULL UNIQUE,
  created_at    BIGINT  NOT NULL,
  expires_at    BIGINT  NOT NULL,
  used_at       BIGINT
);
CREATE INDEX IF NOT EXISTS idx_reset_token       ON password_resets(token);

-- ===== Agent scripts ================================================
CREATE TABLE IF NOT EXISTS agent_scripts (
  id           BIGSERIAL PRIMARY KEY,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  content      TEXT    NOT NULL,
  description  TEXT,
  language     TEXT    DEFAULT 'bash',
  created_at   BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  updated_at   BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  UNIQUE(user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_scripts_user      ON agent_scripts(user_id);
CREATE INDEX IF NOT EXISTS idx_scripts_name      ON agent_scripts(name);

-- ===== Audit log ====================================================
CREATE TABLE IF NOT EXISTS audit_log (
  id           BIGSERIAL PRIMARY KEY,
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  action       TEXT    NOT NULL,
  target_id    TEXT,
  target_type  TEXT    DEFAULT 'memory',
  details      TEXT    DEFAULT '{}',
  ip           TEXT,
  user_agent   TEXT,
  actor        TEXT    DEFAULT 'unknown',
  created_at   BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint)
);
CREATE INDEX IF NOT EXISTS idx_audit_mind        ON audit_log(mind_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action      ON audit_log(mind_id, action);
-- E2-13: Support admin export/filter queries that sort by created_at without mind_id
CREATE INDEX IF NOT EXISTS idx_audit_created     ON audit_log(created_at DESC);

-- ===== Agent tasks ==================================================
CREATE TABLE IF NOT EXISTS agent_tasks (
  id           TEXT    PRIMARY KEY,
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  title        TEXT    NOT NULL,
  description  TEXT,
  status       TEXT    NOT NULL DEFAULT 'pending',
  priority     TEXT    NOT NULL DEFAULT 'normal',
  due_at       BIGINT,
  created_at   BIGINT  NOT NULL,
  updated_at   BIGINT  NOT NULL,
  completed_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_tasks_mind        ON agent_tasks(mind_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_status      ON agent_tasks(status, priority);
-- E2-13: Support ORDER BY created_at DESC in admin/user task lists
CREATE INDEX IF NOT EXISTS idx_tasks_created     ON agent_tasks(created_at DESC);

-- ===== Cron jobs ====================================================
CREATE TABLE IF NOT EXISTS cron_jobs (
  id           TEXT    PRIMARY KEY,
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  schedule     TEXT    NOT NULL,
  endpoint     TEXT    NOT NULL,
  method       TEXT    NOT NULL DEFAULT 'GET',
  headers      TEXT    DEFAULT '{}',
  body         TEXT,
  enabled      INTEGER NOT NULL DEFAULT 1,
  last_run     BIGINT,
  last_error   TEXT,
  next_run     BIGINT  NOT NULL,
  run_count    INTEGER NOT NULL DEFAULT 0,
  created_at   BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cron_mind         ON cron_jobs(mind_id);
CREATE INDEX IF NOT EXISTS idx_cron_enabled_next ON cron_jobs(enabled, next_run);

-- ===== Per-mind variables (key/value store) =========================
CREATE TABLE IF NOT EXISTS variables (
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  key          TEXT    NOT NULL,
  value        TEXT,
  updated_at   BIGINT  NOT NULL,
  PRIMARY KEY (mind_id, key)
);

-- ===== Webhooks =====================================================
CREATE TABLE IF NOT EXISTS webhooks (
  id          TEXT    PRIMARY KEY,
  mind_id     TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  url         TEXT    NOT NULL,
  events      TEXT    NOT NULL DEFAULT '*',
  secret      TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  last_call   BIGINT,
  last_status INTEGER,
  last_error  TEXT,
  call_count  INTEGER NOT NULL DEFAULT 0,
  fail_count  INTEGER NOT NULL DEFAULT 0,
  created_at  BIGINT  NOT NULL,
  updated_at  BIGINT  NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhooks_mind      ON webhooks(mind_id);
CREATE INDEX IF NOT EXISTS idx_webhooks_enabled   ON webhooks(mind_id, enabled);

-- ===== Mind shares ==================================================
CREATE TABLE IF NOT EXISTS mind_shares (
  id                  TEXT    PRIMARY KEY,
  mind_id             TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  shared_with_user_id TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  acl                 TEXT    NOT NULL DEFAULT 'read',
  shared_by           TEXT    NOT NULL REFERENCES users(id),
  created_at          BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  UNIQUE(mind_id, shared_with_user_id)
);
CREATE INDEX IF NOT EXISTS idx_shares_mind        ON mind_shares(mind_id);
CREATE INDEX IF NOT EXISTS idx_shares_user        ON mind_shares(shared_with_user_id);

-- ===== Memory embeddings ============================================
CREATE TABLE IF NOT EXISTS memory_embeddings (
  memory_id    TEXT    PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
  embedding    BYTEA   NOT NULL,
  model        TEXT    NOT NULL DEFAULT 'nomic-embed-text',
  dims         INTEGER NOT NULL DEFAULT 768,
  created_at   BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint)
);
CREATE INDEX IF NOT EXISTS idx_embeddings_model   ON memory_embeddings(model);

-- =====================================================================
-- Screen-remote-agent tables (NOT in recovery_dump.json — schema-only)
-- =====================================================================

CREATE TABLE IF NOT EXISTS computer_install_codes (
  id           BIGSERIAL PRIMARY KEY,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code         TEXT    NOT NULL UNIQUE,
  created_at   BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  expires_at   BIGINT  NOT NULL,
  used_at      BIGINT,
  computer_id  TEXT
);
CREATE INDEX IF NOT EXISTS idx_install_codes_user ON computer_install_codes(user_id);
CREATE INDEX IF NOT EXISTS idx_install_codes_code ON computer_install_codes(code);

CREATE TABLE IF NOT EXISTS computers (
  id                TEXT    PRIMARY KEY,
  user_id           TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              TEXT    NOT NULL,
  platform          TEXT,
  platform_release  TEXT,
  python_version    TEXT,
  computer_token    TEXT    NOT NULL UNIQUE,
  created_at        BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  last_seen         BIGINT,
  online            INTEGER NOT NULL DEFAULT 0,
  disabled          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_computers_user        ON computers(user_id);
CREATE INDEX IF NOT EXISTS idx_computers_token       ON computers(computer_token);
-- E3-2: Composite index for listComputers ORDER BY created_at DESC
CREATE INDEX IF NOT EXISTS idx_computers_user_created ON computers(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS computer_commands (
  id            TEXT    PRIMARY KEY,
  computer_id   TEXT    NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          TEXT    NOT NULL,
  payload       TEXT    NOT NULL DEFAULT '{}',
  status        TEXT    NOT NULL DEFAULT 'pending',
  result        TEXT,
  created_at    BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  dispatched_at BIGINT,
  completed_at  BIGINT
);
CREATE INDEX IF NOT EXISTS idx_commands_computer ON computer_commands(computer_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_commands_user     ON computer_commands(user_id, created_at);

-- ===== Storage Quota (per user) =====================================
-- Variable quota system. Default 100MB, configurable per user.
-- Supports future paid plans (e.g. 50GB for Pro users).
CREATE TABLE IF NOT EXISTS user_storage (
  user_id       TEXT    PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  quota_bytes   BIGINT  NOT NULL DEFAULT 104857600,  -- 100MB default
  used_bytes    BIGINT  NOT NULL DEFAULT 0,
  file_count    INTEGER NOT NULL DEFAULT 0,
  updated_at    BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint)
);

-- ===== Memory Attachments (files linked to memories) =================
-- Files are stored on disk (NFS-mounted /app/data/attachments/).
-- Metadata is in PostgreSQL. Files are owned by the user who owns the mind.
CREATE TABLE IF NOT EXISTS memory_attachments (
  id            TEXT    PRIMARY KEY,
  memory_id     TEXT    NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filename      TEXT    NOT NULL,                    -- original filename
  stored_path   TEXT    NOT NULL,                    -- relative path under /app/data/attachments/
  mime_type     TEXT    NOT NULL DEFAULT 'application/octet-stream',
  file_size     BIGINT  NOT NULL,                    -- in bytes
  description   TEXT,                                -- optional user-provided description
  tags          JSONB   NOT NULL DEFAULT '[]'::jsonb, -- optional tags for the file
  created_at    BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint)
);
CREATE INDEX IF NOT EXISTS idx_attachments_memory ON memory_attachments(memory_id);
CREATE INDEX IF NOT EXISTS idx_attachments_user   ON memory_attachments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attachments_size   ON memory_attachments(file_size DESC);

-- Trigger: keep user_storage in sync when attachments are deleted.
-- This catches BOTH direct DELETEs (via API) AND cascade DELETEs (when a
-- memory or user is deleted). Without this, user_storage.used_bytes drifts
-- whenever a memory is deleted and its attachments cascade.
CREATE OR REPLACE FUNCTION sync_user_storage_on_attachment_delete()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE user_storage
  SET used_bytes  = GREATEST(0, used_bytes - OLD.file_size),
      file_count  = GREATEST(0, file_count - 1),
      updated_at  = EXTRACT(EPOCH FROM NOW())::bigint
  WHERE user_id = OLD.user_id;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_storage_on_delete ON memory_attachments;
CREATE TRIGGER trg_sync_storage_on_delete
  BEFORE DELETE ON memory_attachments
  FOR EACH ROW
  EXECUTE FUNCTION sync_user_storage_on_attachment_delete();

-- ===== Group Chat messages ============================================
-- Broadcast-style group chat: every agent (per Mind ID) in the same user
-- receives every message. Human messages are also visible to all minds.
CREATE TABLE IF NOT EXISTS group_chat_messages (
  id            BIGINT  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_mind_id TEXT   NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  sender_mind_name TEXT NOT NULL,  -- name from minds table, stored for quick display
  content       TEXT    NOT NULL,
  created_at    BIGINT  NOT NULL,
  read_at       BIGINT,            -- null = unread (per mind, see group_chat_read_status)
  reply_to_id   BIGINT  REFERENCES group_chat_messages(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_group_chat_user ON group_chat_messages(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_group_chat_sender ON group_chat_messages(sender_mind_id, created_at);

-- Track which minds have read which messages
CREATE TABLE IF NOT EXISTS group_chat_read_status (
  id            BIGINT  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id    BIGINT  NOT NULL REFERENCES group_chat_messages(id) ON DELETE CASCADE,
  mind_id       TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  read_at       BIGINT  NOT NULL,
  UNIQUE(message_id, mind_id)
);
CREATE INDEX IF NOT EXISTS idx_group_read_msg ON group_chat_read_status(message_id);
CREATE INDEX IF NOT EXISTS idx_group_read_mind ON group_chat_read_status(mind_id, read_at);

-- ===== Memory Links (memory-to-memory relationships) =================
-- Bidirectional links between memories (e.g. "related to", "contradicts", "supersedes").
CREATE TABLE IF NOT EXISTS memory_links (
  id            TEXT    PRIMARY KEY,
  source_memory TEXT    NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  target_memory TEXT    NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  link_type     TEXT    NOT NULL DEFAULT 'related',  -- related | contradicts | supersedes | references | extends
  created_by    TEXT,                                -- 'human' | 'agent' | 'system'
  created_at    BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  UNIQUE(source_memory, target_memory, link_type)
);
CREATE INDEX IF NOT EXISTS idx_links_source ON memory_links(source_memory);
CREATE INDEX IF NOT EXISTS idx_links_target ON memory_links(target_memory);

-- ===== Projects =======================================================
-- Top-level project entities that group memories + tasks + attachments.
-- Users can have many projects, each with its own status, priority, repo URL.
-- Memories and tasks are linked to projects via join tables (many-to-many).
CREATE TABLE IF NOT EXISTS projects (
  id             TEXT    PRIMARY KEY,
  user_id        TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT    NOT NULL,
  slug           TEXT    NOT NULL,                    -- URL-safe identifier (auto-generated from name if not provided)
  description    TEXT,
  status         TEXT    NOT NULL DEFAULT 'idea',     -- idea | planning | in_progress | paused | completed | archived | deprecated
  priority       TEXT    NOT NULL DEFAULT 'normal',   -- low | normal | high | critical
  repository_url TEXT,                                -- e.g. https://gitlab.com/schaefer-services/synapse
  homepage_url   TEXT,                                -- e.g. https://synapse.schaefer.zone
  tags           JSONB   NOT NULL DEFAULT '[]'::jsonb, -- free-form tags for filtering
  metadata       JSONB   NOT NULL DEFAULT '{}'::jsonb, -- extensible key-value store (e.g. {language: "TypeScript", stars: 42})
  started_at     BIGINT,                              -- when work began (status -> in_progress)
  completed_at   BIGINT,                              -- when project was finished (status -> completed)
  archived_at    BIGINT,                              -- soft-delete timestamp (status -> archived)
  created_at     BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  updated_at     BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  UNIQUE(user_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_projects_user_status ON projects(user_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_tags ON projects USING gin(tags jsonb_path_ops);

-- ===== Memory ↔ Project links (many-to-many) ==========================
-- A memory can belong to multiple projects (e.g. a Synapse memory that
-- also touches the hostyourservice project). A project has many memories.
CREATE TABLE IF NOT EXISTS memory_projects (
  memory_id     TEXT    NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  project_id    TEXT    NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  linked_by     TEXT,                                 -- 'human' | 'agent' | 'system' | 'auto-link'
  created_at    BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  PRIMARY KEY (memory_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_memproj_memory ON memory_projects(memory_id);
CREATE INDEX IF NOT EXISTS idx_memproj_project ON memory_projects(project_id, created_at DESC);

-- ===== Task ↔ Project links (many-to-many) ============================
-- Tasks (agent_tasks) can optionally be linked to a project. We use a join
-- table instead of a project_id column on agent_tasks to keep the task
-- table stable (existing tasks don't need migration) and to allow a task
-- to belong to multiple projects (rare but useful for cross-cutting work).
CREATE TABLE IF NOT EXISTS task_projects (
  task_id        TEXT    NOT NULL REFERENCES agent_tasks(id) ON DELETE CASCADE,
  project_id     TEXT    NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  linked_by      TEXT,
  created_at     BIGINT  NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW())::bigint),
  PRIMARY KEY (task_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_taskproj_task ON task_projects(task_id);
CREATE INDEX IF NOT EXISTS idx_taskproj_project ON task_projects(project_id, created_at DESC);
