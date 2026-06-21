FROM node:22-slim

# Install git + ca-certificates (for git clone over HTTPS)
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Clone repo at build time (cached layer)
# This is a public repo - no auth needed
RUN git clone https://gitlab.com/schaefer-services/synapse.git . \
    && npm install \
    && npm run build \
    && npm prune --production \
    && mkdir -p /app/data

# Copy entrypoint script
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 12800

# Use entrypoint that pulls latest changes before starting
ENTRYPOINT ["/entrypoint.sh"]
