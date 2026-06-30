#!/bin/sh
set -e

# =====================================================================
# Synapse Memory API — container entrypoint
# =====================================================================
# Responsibilities:
#   1. Pull the latest code from git (if the repo is bundled in the image)
#   2. Rebuild if source changed
#   3. Wait for PostgreSQL to be reachable
#   4. If the database is empty, run the SQLite → PostgreSQL migration
#      (imports recovery_dump.json if present at /app/data/)
#   5. Start the Fastify server
#
# STABILITY FIX 2026-07-01:
#   - git fetch / git reset failures no longer block startup. If GitLab
#     is unreachable (Gitaly 503, network partition, etc.), we proceed
#     with the code that's already in the image. This prevents daily
#     outages caused by GitLab downtime crashing the container on restart.
#   - All git operations are wrapped in explicit error handlers that log
#     a warning and continue, rather than `set -e` aborting the entrypoint.
#   - PostgreSQL wait timeout is now 90s (was 60s) to handle slow NFS
#     mounts on container restart.
# =====================================================================

cd /app

echo "=== Synapse Memory API - Startup ==="
echo "Current commit: $(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"

# ---------------------------------------------------------------------
# Step 1–2: git pull + rebuild on source change
# ---------------------------------------------------------------------
# STABILITY: Wrap each git operation in its own error handler. A failed
# `git fetch` (GitLab down, network issue) MUST NOT abort the entrypoint.
# We log a warning and proceed with the bundled image code.
# ---------------------------------------------------------------------
GIT_FETCH_OK=0
if git fetch origin 2>&1; then
    GIT_FETCH_OK=1
else
    echo "WARNING: git fetch failed (GitLab unreachable?). Proceeding with image code."
    echo "         Current commit: $(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
fi

if [ "$GIT_FETCH_OK" = "1" ]; then
    BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")

    LOCAL=$(git rev-parse HEAD)
    REMOTE=$(git rev-parse "origin/$BRANCH" 2>/dev/null || echo "$LOCAL")

    if [ "$LOCAL" != "$REMOTE" ]; then
        echo "Updates found! Local: $LOCAL, Remote: $REMOTE"
        echo "Resetting to origin/$BRANCH..."

        # STABILITY: If git reset fails (corrupted refs, disk full), don't
        # abort — fall back to the current commit. A failed reset leaving
        # the repo in a weird state would crash `npm run build` next.
        if ! git reset --hard "origin/$BRANCH" 2>&1; then
            echo "WARNING: git reset failed. Proceeding with current commit ($LOCAL)."
        else
            # Re-install dependencies if package.json changed
            if ! git diff --quiet HEAD@{1} HEAD -- package.json 2>/dev/null; then
                echo "package.json changed, re-installing dependencies..."
                npm install || echo "WARNING: npm install failed, using existing node_modules."
            fi

            # Rebuild TypeScript if src/ or scripts/ changed
            if ! git diff --quiet HEAD@{1} HEAD -- src/ scripts/ tsconfig.json tsconfig.scripts.json 2>/dev/null; then
                echo "Source changed, rebuilding TypeScript..."
                # STABILITY: If build fails, fall back to existing dist/. This
                # prevents a TS compile error in a new commit from bricking
                # the container permanently.
                if npm run build; then
                    npm prune --production || true
                else
                    echo "WARNING: TypeScript build failed. Falling back to existing dist/."
                    echo "         This may be outdated but should still boot."
                fi
            fi

            echo "Now at commit: $(git rev-parse --short HEAD)"
        fi
    else
        echo "Already up to date."
    fi
fi

# ---------------------------------------------------------------------
# Step 3: wait for PostgreSQL to be reachable
# ---------------------------------------------------------------------
if [ -n "$DATABASE_URL" ]; then
    echo "=== Waiting for PostgreSQL ==="
    # STABILITY: Increased from 60s to 90s — NFS mounts can be slow on
    # container restart, and a 60s timeout was causing false negatives
    # during morning peak load.
    MAX_WAIT=${POSTGRES_WAIT_TIMEOUT:-90}
    WAITED=0
    # Use a simple connection probe instead of --check-empty (which returns 1
    # when the DB has data, causing an infinite wait loop).
    # Write probe to /app so ESM module resolution finds node_modules/pg.
    cat > /app/pg-probe.mjs <<'PROBE_EOF'
import { Pool } from 'pg';
const p = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2000 });
p.query('SELECT 1').then(() => process.exit(0)).catch(() => process.exit(1)).finally(() => p.end());
PROBE_EOF
    until node /app/pg-probe.mjs 2>/dev/null; do
        WAITED=$((WAITED + 2))
        if [ "$WAITED" -ge "$MAX_WAIT" ]; then
            echo "ERROR: PostgreSQL not reachable after ${MAX_WAIT}s — proceeding anyway (app may crash)."
            break
        fi
        echo "  PostgreSQL not ready yet (waited ${WAITED}s)…"
        sleep 2
    done
    if [ "$WAITED" -lt "$MAX_WAIT" ]; then
        echo "  PostgreSQL is reachable."
    fi

    # -----------------------------------------------------------------
    # Step 4: run migration on first startup (if DB is empty)
    # -----------------------------------------------------------------
    echo "=== Checking PostgreSQL database state ==="
    if node dist/scripts/migrate-to-postgres.js --check-empty; then
        echo "=== Database is empty — running migration ==="
        DUMP_PATH="${DUMP_PATH:-/app/data/recovery_dump.json}"
        if [ -f "$DUMP_PATH" ]; then
            echo "    Importing from $DUMP_PATH..."
            node dist/scripts/migrate-to-postgres.js
        else
            echo "    WARNING: $DUMP_PATH not found."
            echo "    Running migration anyway (schema will be created, no data imported)."
            node dist/scripts/migrate-to-postgres.js || true
        fi
    else
        echo "=== Database already populated — skipping migration ==="
    fi
else
    echo "WARNING: DATABASE_URL is not set — skipping PostgreSQL migration."
    echo "         The app will fail to start unless db/index.ts falls back to SQLite."
fi

# ---------------------------------------------------------------------
# Step 5: start the app
# ---------------------------------------------------------------------
echo "=== Starting Synapse Memory API ==="
exec node dist/server.js
