# Changelog

All notable changes to the Synapse project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Performance

#### Cycle E — Performance & Architecture (2026-06-26)

**Planned (documented before implementation per CHANGELOG-First rule):**
- E-1: Remove dead `pollCommands` (sync) with `Atomics.wait` — catastrophic event loop freeze if ever called from request handler
- E-2: Add eviction to `heartbeats` Map — unbounded memory growth on every chat poll
- E-3: Document async bcrypt conversion as architecture task (6 sync bcrypt calls block event loop 100-250ms each)
- E-4: Add LIMIT to `semanticSearch` embedding join query
- E-5: Add LIMIT to `/mind/export` queries
- E-6: Add 10 composite indexes for better query coverage, drop 4 redundant indexes
- E-8: Add cleanup interval to `computerRegRateLimit` Map
- E-10: Replace string concatenation with Array.join() in `recallAsPrompt`
- E-11: Add `.unref()` to 4 server-side `setInterval` calls

### Security

#### Cycle D — Security Audit (2026-06-26)

**Iteration 1 (commit 7e555c2):**
- **Fixed** Open Redirect via `?redirect=` query parameter in auth.ts and admin/routes.ts — now validates redirect target is a relative path starting with `/`
- **Fixed** XSS via `?redirect=` injection into `<script>` block — replaced string interpolation with `JSON.stringify()` for safe JS-escaping
- **Fixed** XSS in import.ts — unescaped error message passed to `innerHTML` now uses `escapeHtml()`
- **Fixed** JWT secret fallback `'change-me-in-prod'` — production now fails fast with clear error message; test mode uses secure random fallback
- **Fixed** Missing rate limiting on login/register endpoints — added `@fastify/rate-limit` (10 req/min per IP, disabled in test mode)
- **Fixed** Cookie `secure` flag depended on `NODE_ENV` — now defaults to `secure: true`, only `false` in test mode
- **Fixed** Webhook URLs had no validation — added `isWebhookUrlAllowed()` blocking private IPs and internal hostnames
- **Fixed** VAPID private key logged to console — removed from log output

**Iteration 2 (commit 9565e70):**
- **Fixed** SSRF hardening in `isUrlAllowed()` — blocked IPv6-mapped IPv4 (`::ffff:127.0.0.1`), hex IP notation (`0x7f000001`), decimal IP notation (`2130706433`), fixed dead self-check bug (hostname vs hostname:port), added `redirect: 'manual'` to prevent redirect-based SSRF
- **Fixed** Same SSRF hardening applied to `isWebhookUrlAllowed()` in webhooks.ts
- **Fixed** FTS5 MATCH injection — search queries now wrapped in double quotes (phrase search instead of operator search)
- **Fixed** LIKE wildcard injection — `%` and `_` characters escaped with `ESCAPE '\'`
- **Fixed** Tag LIKE JSON injection — double quotes in tag filter escaped
- **Fixed** User enumeration via registration — duplicate registration now returns generic 200 response instead of 409/email_exists
- **Fixed** Full Mind API keys exposed in GET /minds — keys now truncated to 12 chars with `...` suffix
- **Added** Identifier validation to `columnExists()` — regex `^[a-z_][a-z0-9_]*$` as defense-in-depth

**Iteration 3 (commit f084064):**
- **Fixed** No rate limiting on Bearer-Token API endpoints — added per-identity rate limiting (120 req/min per mind/user ID, disabled in test mode)
- **Fixed** Computer registration had no rate limit — added 5 req/min per IP to prevent brute-force on install codes
- **Fixed** Import bypassed `storeMemory()` validation — now uses `storeMemory()` for proper category/priority validation, confidence calculation, source fallback, and audit logging

**Iteration 4 (uncommitted, pending):**
- **Fixed** XSS in admin user list `onsubmit` handlers — replaced `escapeHtml()` in inline JS `confirm()` with `JSON.stringify()` for safe string interpolation
- **Fixed** Open Redirect via `Referer` header in admin memory verify/unverify — replaced attacker-controlled `req.headers.referer` with safe default redirect
- **Fixed** SSRF in admin script import — added full URL validation (protocol, private IP, redirect blocking with `redirect: 'manual'`)
- **Fixed** SSRF in webhook dispatch — added `webhookSafeFetch()` function that blocks redirect chains to internal IPs
- **Fixed** Information disclosure in registration error — replaced internal `e.message` with generic error message
- **Fixed** Impersonation cookies missing `secure` flag — added `secure: process.env.NODE_ENV !== 'test'` to 3 cookie set operations

### Added
- 13 new security tests (199/199 passing)

**Iteration 4 (commit 378e53c):**
- **Fixed** CRITICAL XSS in `onsubmit` confirm dialogs — `JSON.stringify()` produces `"` which breaks HTML attribute context, enabling attribute injection. Replaced ALL 10 `onsubmit` handlers with safe `data-confirm`/`data-email` + `this.dataset.*` pattern across `admin-routes.ts` and `admin/routes.ts`
- **Fixed** Open Redirect via `Referer` header in verify/unverify endpoints — replaced attacker-controlled `req.headers.referer` with safe default redirect
- **Fixed** SSRF in admin script import — added full URL validation (protocol check, private IP blocking, `redirect: 'manual'`)
- **Fixed** SSRF in webhook dispatch — added `webhookSafeFetch()` that blocks redirect chains to internal IPs
- **Fixed** Information Disclosure in registration error — replaced internal `e.message` with generic error message
- **Fixed** Impersonation cookies missing `secure` flag — added conditional secure flag to 3 cookie operations
- **Added** 3 new i18n keys (`scripts.invalid_url`, `scripts.only_http_https`, `scripts.no_private_ips`) across all 20 languages
- **Added** CHANGELOG.md (this file) — documenting all changes from Cycles A through D
- **Updated** tests for new patterns (217/217 passing, 23 new/updated)

## [Cycle C] — Mobile/PWA & Accessibility (2026-06-26)

### Changed
- Removed `maximum-scale=1` from viewport meta (accessibility violation — prevents zooming)
- Added `viewport-fit=cover` to 4 HTML templates
- Added `theme-color` meta tag to 3 pages
- Added `:focus-visible` CSS styles for keyboard navigation across all routes
- Added `.sr-only` utility CSS class

### Accessibility (WCAG)
- Fixed critical contrast issue: chat unread badge 2.69:1 → 7.28:1
- Added `aria-live` regions to dynamic status/error areas
- Added `aria-controls` to auth tabs, `role="tabpanel"` to tab panels
- Added focus management to auth dialog (auto-focus, tab-switch focus)
- Resized ~30 admin buttons to minimum 44px touch targets with `touch-action: manipulation`
- Replaced `<span onclick>` with `<button aria-label>` for chat file remove (44px)
- Added `role="log"` + `aria-live="polite"` to chat messages container
- Added focus trap to auth dialog (Tab/Shift+Tab wrapping)
- Associated 40+ labels with form inputs via `for`/`id`
- Removed 20 inline style overrides that broke 44px touch targets
- Added `aria-label` to 3 select dropdowns
- Added skip-to-content links to all routes (admin, chat, auth, import, human, root, help)
- Added `<main>` landmark to root.ts and help.ts
- Added semantic `<ul>/<li>` navigation structure to human.ts

### Security
- Changed admin password field from `type="text"` to `type="password"` with proper `autocomplete`
- Added `for`/`id` label associations in admin forms
- Added missing `autocomplete` attributes across all forms

### PWA
- Added PWA meta tags (manifest, apple-touch-icon, apple-mobile-web-app-capable, status-bar-style) to all 8 route files

### i18n
- Dynamic `lang` attribute via `detectLang(req)` on root.ts, help.ts, chat.ts, import.ts
- RTL support (`dir="rtl"`) for all routes

## [Cycle B] — Power-User Journey (2026-06-25)

### Security
- **Fixed** SSRF via Cron-Jobs — added `isUrlAllowed()` with 6 tests blocking private IPs
- **Fixed** No webhook retry on transient failures — added exponential backoff (3 retries)
- **Fixed** No webhook rate limit — added max 20 webhooks/mind with 429 response
- **Fixed** Admin import had no size limit — added 5MB payload limit

### Refactor
- Extracted duplicated embed-batch code (~70 lines) into `handleEmbedBatch()` function
- Added English keywords for import categorization (was German-only)

### Added
- 63 new tests (190/190 total)

## [Cycle A] — Onboarding Journey (2026-06-25)

### Fixed
- Registration tab ignored `?tab=register` query parameter — added server-side `initialTab` variable
- Dashboard showed hardcoded German hint text — replaced with `t()` + `detectLang(req)`
- Dashboard had no onboarding guidance for 0-mind users — added green onboarding banner
- Mind key page key was not copyable — added copy buttons with `execCommand` fallback
- Chat showed empty page with cryptic "never" timestamp — added empty state and waiting indicator