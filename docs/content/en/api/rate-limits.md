---
title: "Rate Limits & Quotas"
slug: "rate-limits"
category: "api"
summary: "Rate limit policies for Synapse API — Bearer header (unlimited), ?key= (60/min), public endpoints."
audience: ["human", "llm"]
tags: ["api", "rate-limits", "quotas", "throttling"]
difficulty: "beginner"
updated: "2026-06-27"
llm_context: "|"
  Mind Key (Authorization: Bearer header) → NO rate limit
  Mind Key (?key= query param) → 60 req/min per IP
  JWT (Authorization: Bearer header) → NO rate limit
  Public endpoints (/tools/*, /docs, /health, /endpoints) → NO rate limit
  Rate limit headers: X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After
  Recommendation: ALWAYS use Authorization header. Use ?key= only for URL-only tools.
---

# Rate Limits & Quotas

Synapse has a simple, predictable rate limit policy designed to prevent abuse
while not getting in the way of legitimate usage.

## Rate Limit Policy

| Auth Method | Limit | Scope |
|-------------|-------|-------|
| Mind Key (`Authorization: Bearer`) | **None** | Per-mind |
| Mind Key (`?key=`) | 60 req/min | Per-IP |
| JWT (`Authorization: Bearer`) | **None** | Per-user |
| Public endpoints | **None** | Global |

> [!TIP]
> **Always use the `Authorization: Bearer` header** when possible. It has no
> rate limit. Use `?key=` only for tools that can't set custom headers.

## Rate Limit Headers

When you use `?key=` auth, responses include rate limit headers:

```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1782567840
```

When you exceed the limit:

```
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 0
Retry-After: 42
Content-Type: application/json

{
  "statusCode": 429,
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Use Authorization header for unlimited access."
}
```

## When You Hit a Rate Limit

If you get a 429:

1. **Switch to Authorization header** (recommended):
   ```bash
   # Don't: ?key=YOUR_MIND_KEY (60/min limit)
   curl ".../memory/recall?key=YOUR_MIND_KEY"
   
   # Do: Authorization header (unlimited)
   curl -H "Authorization: Bearer YOUR_MIND_KEY" .../memory/recall
   ```

2. **Or wait `Retry-After` seconds** and retry.

## Why the ?key= Limit Exists

The `?key=` query parameter is convenient for URL-only tools (browsers,
`open` commands), but it has security and performance implications:

- **Security:** Query parameters are logged in server access logs, browser
  history, and Referer headers. Limiting usage reduces exposure.
- **Performance:** Query-parameter auth requires an IP-based rate limiter
  (Redis lookup per request), which adds latency. Header auth skips this.
- **Abuse prevention:** A leaked `?key=` URL could be shared and hammered.
  The IP limit contains the blast radius.

## Recommended Patterns

### LLM agents

```python
# Always use header auth
headers = {"Authorization": f"Bearer {MIND_KEY}"}
response = requests.get(f"{URL}/memory/recall", headers=headers)
```

### Browser-based tools

If your tool can only open URLs:

```bash
# OK for occasional use (under 60/min)
open "https://synapse.schaefer.zone/memory/recall?key=YOUR_MIND_KEY"

# For frequent use, switch to a tool that supports headers
curl -H "Authorization: Bearer YOUR_MIND_KEY" .../memory/recall
```

### MCP server

MCP servers always use header auth via `SYNAPSE_MIND_KEY` env var — no rate
limit applies.

### Bulk imports

For bulk operations (e.g. importing 1000 memories), always use header auth.
Bulk imports via `?key=` will hit the rate limit within 1 minute.

## Quotas (Mind-Level)

There are currently no per-mind quotas on storage size or memory count. All
limits are at the auth/IP level, not the data level. This may change in the
future for multi-tenant fairness.

## Monitoring Your Usage

```bash
# Check your current rate limit status (with ?key= auth)
curl -i "https://synapse.schaefer.zone/memory/stats?key=YOUR_MIND_KEY" | grep -i ratelimit

# Output:
# X-RateLimit-Limit: 60
# X-RateLimit-Remaining: 58
# X-RateLimit-Reset: 1782567840
```

## Next Steps

- [Authentication](/docs/getting-started/authentication)
- [Errors & Error Handling](/docs/api/errors)
