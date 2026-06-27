FROM node:20-bookworm

# Fix for "At least one invalid signature was encountered" — refresh keyring first
RUN apt-get update -o Acquire::AllowInsecureRepositories=true \
    && apt-get install -y --no-install-recommends --allow-unauthenticated \
        debian-archive-keyring ca-certificates \
    && apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Default PostgreSQL connection string.
# Override via docker-compose / stack environment in production.
# The placeholder password MUST be replaced before deploying.
#
# IMPORTANT: NODE_ENV=production is intentionally NOT set here during the
# build phase, because it makes `npm install` skip devDependencies
# (typescript, vitest, etc.) which are required for `npm run build`.
# NODE_ENV=production is set in the runtime env vars of the stack file.
ENV DATABASE_URL=postgresql://synapse:CHANGE_ME@postgres:5432/synapse \
    PORT=12800

COPY package.json package-lock.json* ./
# Install ALL dependencies (including dev) — we need typescript for the build.
# `npm install` with no NODE_ENV=production gets devDependencies too.
RUN npm install

COPY tsconfig.json tsconfig.scripts.json ./
COPY src/ ./src/
COPY scripts/ ./scripts/
COPY public/ ./public/
COPY docs/ ./docs/
# Force cache invalidation on source changes by touching the build stamp
ARG BUILD_STAMP=default
RUN echo "BUILD_STAMP=${BUILD_STAMP}" > /app/build-stamp.txt
# Build the app (src/) AND the migration script (scripts/)
RUN npm run build
# Now that the build is done, remove devDependencies to slim the image
RUN npm prune --production
RUN mkdir -p /app/data

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 12800

ENTRYPOINT ["/entrypoint.sh"]
