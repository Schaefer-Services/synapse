-- LLM Memory API – SQLite Schema
-- Path: /app/data/memory.db

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
-- Performance PRAGMAs (Cycle E Iteration 4). These are also set at runtime in
-- db/index.ts for existing databases; kept here so fresh DBs created by direct
-- schema application get them too.
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -64000;
PRAGMA mmap_size = 268435456;

-- Users (human account owners)
CREATE TABLE IF NOT EXISTS users (
  id            TEXT    PRIMARY KEY,          -- UUID
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,             -- bcrypt
  display_name  TEXT,
  created_at    INTEGER NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,   -- 0 = normal user, 1 = admin (can access /admin/panel/*)
  disabled      INTEGER NOT NULL DEFAULT 0    -- 0 = active, 1 = locked out (cannot log in)
);

-- Minds (one per LLM / agent instance)
CREATE TABLE IF NOT EXISTS minds (
  id            TEXT    PRIMARY KEY,          -- UUID
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,             -- "super-z", "chatgpt", "claude"
  description   TEXT,
  mind_key      TEXT    NOT NULL UNIQUE,      -- the Bearer token for this mind
  created_at    INTEGER NOT NULL,
  last_access   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_minds_user ON minds(user_id);
CREATE INDEX IF NOT EXISTS idx_minds_key ON minds(mind_key);

-- Memories (individual knowledge entries)
CREATE TABLE IF NOT EXISTS memories (
  id            TEXT    PRIMARY KEY,          -- UUID
  mind_id       TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  category      TEXT    NOT NULL,             -- identity|preference|fact|project|skill|mistake|context|note
  key           TEXT,                         -- optional, for upsert (same key+mind = update)
  content       TEXT    NOT NULL,
  tags          TEXT    DEFAULT '[]',         -- JSON array of strings
  priority      TEXT    NOT NULL DEFAULT 'normal',  -- critical|high|normal|low
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  expires_at    INTEGER,                      -- null = never forget
  -- Trust model (added 2026-01-15). All nullable/defaulted for backwards compatibility.
  source        TEXT    NOT NULL DEFAULT 'agent',  -- user|agent|tool|system — who/what produced this memory
  confidence    REAL    NOT NULL DEFAULT 1.0,      -- 0.0–1.0 — how certain is this memory?
  verified_at   INTEGER,                      -- null = unverified, epoch = when human confirmed
  verified_by   TEXT,                         -- null = unverified, user_id = who confirmed
  UNIQUE(mind_id, key)                        -- one key per mind
);
CREATE INDEX IF NOT EXISTS idx_memories_mind ON memories(mind_id);
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(mind_id, category);
CREATE INDEX IF NOT EXISTS idx_memories_priority ON memories(mind_id, priority);
-- NOTE: idx_memories_unverified and idx_memories_source are intentionally
-- NOT created here. They reference columns (verified_at, source) that only
-- exist on fresh databases (via CREATE TABLE above) OR after the runtime
-- migrations in db/index.ts run (via ALTER TABLE). On an existing database
-- the CREATE TABLE IF NOT EXISTS is a no-op, so those columns are absent
-- when db.exec(schema) reaches these index statements and SQLite throws
-- "no such column: verified_at" — aborting the whole schema exec before
-- the migrations ever run. The migrations create these indexes after the
-- columns exist.

-- FTS5 full-text search over memory content
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  content,
  tags,
  content='memories',
  content_rowid='rowid'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.rowid, old.content, old.tags);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.rowid, old.content, old.tags);
  INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
END;

-- === Chat ===
-- Async chat between human (browser) and LLM (API).
-- Human sends via /chat/send, LLM polls via /chat/poll.
-- LLM responds via /chat/reply, human sees via /chat/history or WebSocket.
CREATE TABLE IF NOT EXISTS chat_messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT    NOT NULL,             -- 'human' | 'agent'
  content       TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  read_at       INTEGER,                      -- null = unread
  reply_to_id   INTEGER                       -- null = no quote, else = id of quoted message
);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_unread ON chat_messages(user_id, read_at) WHERE read_at IS NULL;

-- Chat file attachments
CREATE TABLE IF NOT EXISTS chat_files (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id    INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  filename      TEXT    NOT NULL,
  mime_type     TEXT    DEFAULT 'application/octet-stream',
  file_size     INTEGER NOT NULL,
  file_data     BLOB    NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_files_msg ON chat_files(message_id);

-- Push subscriptions for Web Push notifications (iOS 16.4+ PWA)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint      TEXT    NOT NULL,
  keys_p256dh   TEXT    NOT NULL,
  keys_auth     TEXT    NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

-- Password reset tokens
CREATE TABLE IF NOT EXISTS password_resets (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token         TEXT    NOT NULL UNIQUE,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reset_token ON password_resets(token);

-- Agent Scripts (persistent storage, shared across all minds of a user)
CREATE TABLE IF NOT EXISTS agent_scripts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  content      TEXT    NOT NULL,
  description  TEXT,
  language     TEXT    DEFAULT 'bash',  -- bash | python | text
  created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_scripts_user ON agent_scripts(user_id);
CREATE INDEX IF NOT EXISTS idx_scripts_name ON agent_scripts(name);

-- === Audit Log (added 2026-01-15) ===
-- Transparent record of every state-changing operation on a Mind.
-- Purpose: give the human visibility into what their LLMs are doing.
-- This is NOT a security boundary — it's a transparency feature.
-- A memory's audit trail dies with the memory (ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  action       TEXT    NOT NULL,             -- memory.stored | memory.updated | memory.deleted |
                                             -- memory.verified | memory.unverified | bulk_delete
  target_id    TEXT,                         -- memory id (NULL for bulk ops)
  target_type  TEXT    DEFAULT 'memory',     -- memory | mind | chat | etc.
  details      TEXT    DEFAULT '{}',         -- JSON: category, key, source, priority, etc. (no full content)
  ip           TEXT,                         -- requester IP (best-effort, behind nginx)
  user_agent   TEXT,                         -- requester UA (best-effort)
  actor        TEXT    DEFAULT 'unknown',    -- 'agent' (Mind Key) | 'human' (JWT) | 'system'
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_audit_mind ON audit_log(mind_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(mind_id, action);

-- === Screen Remote Agent ===
-- Multi-user remote control of computers via screen-remote-agent (github: schaefer-services/screen-remote-agent).
-- Flow:
--   1. User creates an install code in WebUI ("Add Computer")
--   2. install.py on the target computer POSTs the code → gets computer_token
--   3. Agent long-polls /computers/me/poll for commands
--   4. LLM/User queues commands via POST /computers/:id/commands
--   5. Agent executes + POSTs result back

-- One-time install codes (created by user in WebUI, redeemed by install.py)
CREATE TABLE IF NOT EXISTS computer_install_codes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code         TEXT    NOT NULL UNIQUE,         -- short opaque code, e.g. 12-char base32
  created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at   INTEGER NOT NULL,                -- 24h lifetime
  used_at      INTEGER,                          -- null = unused
  computer_id  TEXT                              -- set when redeemed
);
CREATE INDEX IF NOT EXISTS idx_install_codes_user ON computer_install_codes(user_id);
CREATE INDEX IF NOT EXISTS idx_install_codes_code ON computer_install_codes(code);

-- Registered computers (one per install)
CREATE TABLE IF NOT EXISTS computers (
  id            TEXT    PRIMARY KEY,             -- UUID
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,                -- user-given or hostname
  platform      TEXT,                            -- Windows / Linux / Darwin
  platform_release TEXT,
  python_version TEXT,
  computer_token TEXT    NOT NULL UNIQUE,        -- long-lived bearer token for the agent
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  last_seen     INTEGER,                         -- updated by agent on every poll
  online        INTEGER NOT NULL DEFAULT 0,      -- 0 = offline, 1 = online (set from last_seen)
  disabled      INTEGER NOT NULL DEFAULT 0       -- 1 = revoked by user
);
CREATE INDEX IF NOT EXISTS idx_computers_user ON computers(user_id);
CREATE INDEX IF NOT EXISTS idx_computers_token ON computers(computer_token);

-- Queued commands for a computer (LLM enqueues, agent dequeues via long-poll)
CREATE TABLE IF NOT EXISTS computer_commands (
  id            TEXT    PRIMARY KEY,             -- UUID
  computer_id   TEXT    NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          TEXT    NOT NULL,                -- screenshot | click | move | type | key | scroll | drag
  payload       TEXT    NOT NULL DEFAULT '{}',   -- JSON
  status        TEXT    NOT NULL DEFAULT 'pending',  -- pending | running | done | error
  result        TEXT,                            -- JSON result from agent
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  dispatched_at INTEGER,                         -- when agent picked it up
  completed_at  INTEGER                          -- when agent posted result
);
CREATE INDEX IF NOT EXISTS idx_commands_computer ON computer_commands(computer_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_commands_user ON computer_commands(user_id, created_at);

-- === Memory Embeddings (added 2026-06-24, Phase 2 Semantic Search) ===
-- Vector embeddings for semantic similarity search.
-- Uses nomic-embed-text (768 dims) via local Ollama instance.
-- Embeddings are stored as BLOB (Float32Array serialized as Buffer).
-- 768 floats × 4 bytes = 3072 bytes per memory — negligible storage cost.
-- The embedding dies with the memory (ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS memory_embeddings (
  memory_id    TEXT    PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
  embedding    BLOB    NOT NULL,             -- Float32Array, 768 dims × 4 bytes = 3072 bytes
  model        TEXT    NOT NULL DEFAULT 'nomic-embed-text',
  dims         INTEGER NOT NULL DEFAULT 768,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_embeddings_model ON memory_embeddings(model);
