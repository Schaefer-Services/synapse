FROM node:22-slim

# Fix for "At least one invalid signature was encountered" — refresh keyring first
RUN apt-get update -o Acquire::AllowInsecureRepositories=true \
    && apt-get install -y --no-install-recommends --allow-unauthenticated \
        debian-archive-keyring ca-certificates \
    && apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY src/ ./src/
COPY public/ ./public/
# Force cache invalidation on source changes by touching the build stamp
ARG BUILD_STAMP=default
RUN echo "BUILD_STAMP=${BUILD_STAMP}" > /app/build-stamp.txt
RUN npm run build
RUN npm prune --production
RUN mkdir -p /app/data

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 12800

ENTRYPOINT ["/entrypoint.sh"]
