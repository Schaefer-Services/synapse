FROM node:22-slim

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
ENV DATABASE_URL=postgresql://synapse:CHANGE_ME@postgres:5432/synapse \
    NODE_ENV=production \
    PORT=12800

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json tsconfig.scripts.json ./
COPY src/ ./src/
COPY scripts/ ./scripts/
COPY public/ ./public/
# Force cache invalidation on source changes by touching the build stamp
ARG BUILD_STAMP=default
RUN echo "BUILD_STAMP=${BUILD_STAMP}" > /app/build-stamp.txt
# Build the app (src/) AND the migration script (scripts/)
RUN npm run build
RUN npm prune --production
RUN mkdir -p /app/data

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 12800

ENTRYPOINT ["/entrypoint.sh"]
