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
# =====================================================================

cd /app

echo "=== Synapse Memory API - Startup ==="
echo "Current commit: $(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
echo "Pulling latest changes from origin..."

# ---------------------------------------------------------------------
# Step 1–2: git pull + rebuild on source change
# ---------------------------------------------------------------------
if git fetch origin 2>&1; then
    BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")

    LOCAL=$(git rev-parse HEAD)
    REMOTE=$(git rev-parse "origin/$BRANCH" 2>/dev/null || echo "$LOCAL")

    if [ "$LOCAL" != "$REMOTE" ]; then
        echo "Updates found! Local: $LOCAL, Remote: $REMOTE"
        echo "Resetting to origin/$BRANCH..."
        git reset --hard "origin/$BRANCH"

        # Re-install dependencies if package.json changed
        if ! git diff --quiet HEAD@{1} HEAD -- package.json 2>/dev/null; then
            echo "package.json changed, re-installing dependencies..."
            npm install
        fi

        # Rebuild TypeScript if src/ or scripts/ changed
        if ! git diff --quiet HEAD@{1} HEAD -- src/ scripts/ tsconfig.json tsconfig.scripts.json 2>/dev/null; then
            echo "Source changed, rebuilding TypeScript..."
            npm run build
            npm prune --production
        fi

        echo "Now at commit: $(git rev-parse --short HEAD)"
    else
        echo "Already up to date."
    fi
else
    echo "WARNING: git fetch failed, starting with image code"
fi

# ---------------------------------------------------------------------
# Step 3: wait for PostgreSQL to be reachable
# ---------------------------------------------------------------------
if [ -n "$DATABASE_URL" ]; then
    echo "=== Waiting for PostgreSQL ==="
    MAX_WAIT=${POSTGRES_WAIT_TIMEOUT:-60}
    WAITED=0
    # Use a simple connection probe instead of --check-empty (which returns 1
    # when the DB has data, causing an infinite wait loop).
    # Write probe to /app so ESM module resolution finds node_modules/pg.
    cat > /tmp/pg-probe.mjs <<'PROBE_EOF'
import { Pool } from 'pg';
const p = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2000 });
p.query('SELECT 1').then(() => process.exit(0)).catch(() => process.exit(1)).finally(() => p.end());
PROBE_EOF
    until node /tmp/pg-probe.mjs 2>/dev/null; do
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
