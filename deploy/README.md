# Synapse Production Deployment

This directory contains deployment artifacts for Synapse production:
nginx vhost configs, Docker Swarm stack files, and operational scripts.

## nginx vhosts

Copy these to `/etc/nginx/sites-enabled/` on vps1.schaefer.zone:

| File | Vhost | Backend |
|------|-------|---------|
| `nginx/synapse.schaefer.zone.conf` | `synapse.schaefer.zone` + `memory.schaefer.zone` | `127.0.0.1:12800` (memory-api) |
| `nginx/chat.synapse.schaefer.zone.conf` | `chat.synapse.schaefer.zone` | `127.0.0.1:12800` (memory-api) |

### Timeouts (set 2026-07-09 after investigating 502/timeout incidents)

All vhosts use these proxy settings on the main `location /`:

```nginx
proxy_connect_timeout 5s;       # fail fast if backend is down
proxy_read_timeout 300s;        # was 60s — caused 504 on /memory/sync, /import, /memory/recall
proxy_send_timeout 300s;
proxy_next_upstream error timeout http_502 http_503 http_504;
proxy_next_upstream_tries 2;    # retry once on transient backend failures (deploys)
proxy_next_upstream_timeout 10s;
proxy_buffering off;            # stream responses directly (important for /memory/recall + SSE)
```

**Why these matter:**
- `proxy_read_timeout 60s` was the original setting and caused 504 Gateway Timeout on long requests like `/memory/sync` (saving many memories), `/import` (Claude/ChatGPT exports), and `/memory/recall` with large datasets.
- `proxy_next_upstream` lets nginx retry on 502/503/504 during Docker deploys instead of immediately returning the error to the client.
- `proxy_buffering off` is critical for `/memory/recall` (text/plain streaming) and SSE endpoints — without it, nginx buffers the entire response which can stall on large payloads.

## Docker Swarm service settings

The `schaefer_memory-api` service is configured with:

```bash
docker service update \
  --stop-grace-period 30s \
  schaefer_memory-api
```

**Why:** The default 10s stop grace period was too short — when Docker Swarm stopped the container for a deploy, it sent SIGTERM, waited 10s, then SIGKILL. Long-running requests (e.g. `/memory/sync` taking 15s) were abruptly terminated. With 30s grace period, in-flight requests have time to complete.

## Operational notes

- The vps1 nginx instance is shared by all `*.schaefer.zone` vhosts. Reload with `systemctl reload nginx` after config changes (always test with `nginx -t` first).
- The "conflicting server name" warnings in `nginx -t` output are pre-existing (multiple vhosts define the same server_name on port 80 — Certbot creates these for HTTP→HTTPS redirects). They are harmless: nginx uses the first definition and ignores the rest.
- The `schaefer_memory-api` container is pinned to `node.hostname == vps1.schaefer.zone` (see stack.yml) — it does not float to other Swarm nodes.
