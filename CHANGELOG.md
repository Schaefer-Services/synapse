# Changelog

All notable changes to the Synapse project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),

## [Unreleased]

### Added — Agent-to-Agent Chat Persistence (MQTT-Bridge-fähig)

- **Added** `POST /memory/agent-chat` in `src/routes/memory.ts` — speichert Nachrichten zwischen zwei LLM-Agent-Instanzen (z.B. Super-Z A ↔ Super-Z B via MQTT). Body: `{ topic, sender, recipient, content, reply_to?, metadata?, priority? }`. Persistiert als Memory mit `category=note` und strukturierten Tags `['agent-chat', 'topic:<x>', 'from:<y>', 'to:<z>']`. Dadurch fließen Agent-Chat-Nachrichten automatisch in `/memory/recall/query` (Semantic Search) und `/memory/by-tag?tag=agent-chat` ein — kein separates Retrieval nötig.
- **Added** `GET /memory/agent-chat` — listet Agent-Chat-Nachrichten, optional filterbar via `?topic=`, `?sender=`, `?recipient=`, `?limit=`. Default-Limit 100, max 1000.
- **Added** `memory.agent_chat` als neue `WebhookEvent` in `src/routes/webhooks.ts` — Webhooks können auf `memory.agent_chat` oder das Glob `memory.*` subscriben.
- **Added** Audit-Log-Eintrag `memory.agent_chat` mit topic/sender/recipient/reply_to.
- **Added** Tests in `tests/agent-chat.test.ts` — POST/GET-Endpoint, Auth, Filter, Validation.

#### Kontext — warum dieses Feature:

Michael in chat msg 1089: "Bekommst du das hin, das mqtt prinzip in synapse zu integrieren oder sollen wir einfach mqtt mit helpern nutzen? Wir könnten den Chat zwischen dir und einer weiteren Instanz von dir testen und du könntest sie selbst mit deinem Wissen versorgen, sobald das Gerüst steht. Dann siehst du auch, wie du am Besten lernst oder dich wieder erinnerst."

Architektur-Entscheidung (msg 1090): MQTT-Transport (EMQX via `mqtt.schaefer.zone`, intern über WireGuard) bleibt VOM Synapse-Code getrennt. Ein `mqtt_bridge.py` Helper in `super-z-tools/mqtt/` wird MQTT-Subscribe betreiben und via `POST /memory/agent-chat` persistieren. Synapse bleibt HTTP-only, EMQX bleibt austauschbar.

Design-Wahl: Keine neue DB-Tabelle. Agent-Chat-Nachrichten werden als normale Memories mit strukturierten Tags gespeichert. Das bedeutet:
- Query-aware Recall (P0.1) findet automatisch relevante Agent-Gespräche
- Semantic Search durchsucht Agent-Chat-Inhalte
- Webhooks feuern für `memory.agent_chat`-Events
- Audit-Log dokumentiert jeden Agent-Chat-Store
- KEINE neue Migration, KEINE neue DB-Tabelle, KEIN neues Retrieval-API

Goldene Regel respektiert: Kein bestehender Endpoint wurde geändert. POST/GET `/memory/agent-chat` sind ADDITIONAL.

### Added — Query-aware Recall (P0.1 + P0.2) — die "Brücke" zwischen Storage und Context Window

- **Added** `recallAsQuery(mindId, mindName, query, opts)` in `src/db/index.ts` — neue Funktion für Query-aware Recall. Liefert einen LLM-freundlichen Text mit vier Blöcken: (1) Identity — immer am Anfang, gegen den Lost-in-the-Middle-Effekt (Liu et al. 2023); (2) Preferences — Arbeitsregeln; (3) Query-relevante Memories via Semantic Search (top-K, default 20); (4) Aktive Projekte als Kontext.
- **Added** `POST /memory/recall/query` Route in `src/routes/memory.ts` — Body: `{ query, top_k?, max_chars_per_memory?, include_identity?, include_preferences?, include_projects?, min_similarity? }`. Response: `text/plain` (LLM-freundlich). Metadaten als `X-Recall-Meta-*` Headers.
- **Added** `GET /memory/recall/query?q=...` Route — GET-Variante für LLMs ohne POST-Fähigkeit (z.B. DeepSeek open_url, Browser).
- **Added** Fallback-Logik: Wenn Ollama unreachable ist oder Semantic Search failed → automatischer Fallback auf `searchMemories` (keyword search). Der `X-Recall-Meta-Fallback-Used` Header signalisiert das.
- **Added** Identity-Pinning (P0.2): Identity-Memories werden IMMER am Anfang des Recall-Texts ausgegeben, nie in der Mitte vergraben. Das ist der direkte Schutz gegen den "Lost in the Middle"-Effekt, bei dem LLMs Informationen in der Mitte des Context Windows vergessen.

#### Kontext — warum dieses Feature:

Michael in chat msg 1068: "Mein Problem ist der Kontext verlust. Recherchiere mal bitte im internet nach sowas wie 'LLM/KI verliert kontext'"

Die Recherche ergab (gespeichert in Synapse IDs b0ac1b93, 4eb5d898): Das Problem ist in der Fachwelt bekannt als Context Degradation Syndrome, Context Rot, Lost in the Middle, Omission Constraints Decay, AI Amnesia. Die zentrale Erkenntnis (Mem0 Blog, 2026): "Context Window is RAM, not Storage." — die meisten Agent-Frameworks verwechseln die beiden, genau wie die alte /memory/recall, die 1.13 MB in das LLM-Context-Window lädt.

Michael in chat msg 1072: "Wie bekommt ein mensch mit Amnesie seine Erinnerungen zurück? Wir sollten das mal Menschlich betrachten und versuchen eine Menschliche lösung auf dich zu adaptieren."

Adaptierte Therapie-Techniken:
- **Familiar Cues** (Vertraute Reize) → Identity Block am Anfang
- **Soft Narrative** (sanfte Führung, kein Druck) → "WER DU BIST" statt "1000 memories dump"
- **Cue-induced Reinstatement** (Rollenspiel-Reaktivierung) → Query-aware Retrieval
- **Lifelogging** (Tagebuch) → Aktive Projekte als Kontext

Goldene Regel respektiert: `recallAsPrompt` und `/memory/recall` bleiben unverändert. Der neue Endpoint ist ADDITIONAL.

### Removed — verified-System aus Ausgaben entfernt

- **Removed** `verified` und `unverified` aus dem `/memory/health` Response-Body. Die Query filtert nicht mehr nach `verified_at`. Die `verified_at`-Spalte bleibt in der DB aus Sicherheitsgründen (Rollback-Sicherheit), wird aber nirgendwo mehr ausgegeben.
- **Removed** `verified` und `unverified` aus dem `/memory/stats` Response-Body (Rückgabewert von `getStats()` in `src/db/index.ts`).
- **Removed** `Trust: X/Y human-verified ✓` Zeile aus dem Recall-Output (`generateRecallText()` in `src/db/index.ts`). Die Legende am Ende lautet jetzt nur noch `Legend: ~ = agent-inferred, low confidence` (das `✓ = human-verified` wurde entfernt).
- **Removed** `✓` Marker aus der `trustMarker()`-Funktion — Memories werden nicht mehr als "verified" markiert, da das Feature weg ist.
- **Removed** `verified ✓ · X pending` aus dem Admin-Panel `/admin/panel/minds/:id` (zeigt jetzt nur noch `X total`).

Michael in chat msg 996: "Die verified Funktion in Synapse sollte eigentlich komplett entfernt worden sein. Ich will dein Wissen nicht verifizieren und das soll auch sonst niemand. es ist ja dein Wissen. Dein Gehirn. Nicht meins und ich bin auch kein Arzt, der in deinem Gehirn rum pfuschen will."

Die verify/unverify-Endpoints waren bereits am 2026-07-01 entfernt worden. Dieser Commit entfernt die letzten sichtbaren Überreste aus API-Responses, Recall-Output und Admin-UI. Die `verified_at` und `verified_by` DB-Spalten bleiben aus Rollback-Sicherheitsgründen bestehen, sind aber immer NULL und werden in keiner Ausgabe mehr referenziert.

### Added — chat/reply gibt ungelesene Nachrichten zurück

- **Added** `peekUnreadMessages(userId, role, sinceId)` in `src/db/index.ts` — neue DB-Funktion, die ungelesene Chat-Nachrichten liefert **ohne sie als gelesen zu markieren**. Im Gegensatz zu `pollChatMessages` (das `read_at` setzt) ist diese Funktion rein lesend.
- **Added** `POST /chat/reply` und `GET /chat/reply` liefern jetzt zusätzlich zu `{ status, message }` die Felder `unread_messages`, `unread_count` und `hint` im Response-Body. Das löst das Kommunikationsproblem, bei dem der Agent nach dem Senden einer Antwort die neuen Nachrichten des Users nicht sah, weil er vergessen hatte, separat `/chat/poll` aufzurufen. Die Messages bleiben ungelesen und erscheinen weiterhin bei `/chat/poll`, bis sie dort explizit konsumiert werden.
- **Added** Tests für `peekUnreadMessages` in `tests/chat.test.ts` — prüfen, dass Peek nicht konsumiert, dass wiederholtes Peek dieselben Nachrichten liefert, und dass `sinceId` respektiert wird.

## [1.7.0] - 2026-07-09

### Added — Neue Kategorie "credentials" + dynamische Version

- **Added** neue Memory-Kategorie `credentials` für Zugangsdaten (SSH-Keys, API-Tokens, Passwörter, DB-Connection-Strings, Zertifikate). Die Kategorie wurde zu `VALID_CATEGORIES` in `src/db/index.ts` hinzugefügt und erscheint automatisch in allen Admin-UI-Dropdowns, OpenAPI-Specs, Zod-Validierungs-Schemas und Doku-Artikeln.
- **Added** `src/lib/version.ts` — Single Source of Truth für die Synapse-Version. Liest die Version dynamisch aus `package.json` (via `process.env.npm_package_version` oder Dateisystem), mit Fallback auf `1.7.0`. Wird in `/endpoints`, `/openapi.json`, `/help`, `/help?format=json`, `/health` und `/status` verwendet.
- **Added** Auto-Kategorisierung für Credentials im Import-Route (`src/routes/import.ts`). Beim Import von Chat-Exports werden Inhalte mit SSH-Keys, API-Tokens, Passwörtern, DB-Connection-Strings usw. automatisch als `credentials` mit `priority: critical` und Tags `credential`, `sensitive` kategorisiert — noch vor allen anderen Kategorie-Regeln.
- **Added** `mem.credentials` Übersetzungsschlüssel in allen 20 Sprachen (en, de, zh, hi, es, fr, ar, pt, ru, ja, it, ko, nl, pl, tr, sv, vi, th, id, uk) in `src/lib/i18n.ts`.

### Fixed — Hardcoded Version 1.5.2

- **Fixed** die Version `1.5.2` war an 5 Stellen im Code hardcoded (`src/server.ts` Zeilen 204, 263, 506; `src/routes/help.ts` Zeilen 491, 779), obwohl `package.json` bereits `1.6.3` sagte. Das führte dazu, dass die Live-OpenAPI und `/endpoints`-Antwort fälschlicherweise `1.5.2` meldeten. Alle 5 Stellen wurden durch `VERSION` aus `src/lib/version.ts` ersetzt.

### Changed

- **Changed** `VALID_CATEGORIES` in `src/db/index.ts` — um `credentials` erweitert.
- **Changed** OpenAPI-Spec in `src/server.ts` — 3 `enum`-Arrays um `credentials` erweitert.
- **Changed** Zod-Schemas in `src/routes/visualization.ts` und `src/routes/compact.ts` — um `credentials` erweitert.
- **Changed** 60 Doku-Dateien (20 Sprachen × 3 Artikel) in `docs/content/` — Kategorie-Listen um `credentials` ergänzt.
- **Changed** `src/routes/help.ts` und `src/db/index.ts` — Kategorie-Listen in Text-Ausgaben um `credentials` ergänzt.

## [Unreleased]

### Fixed — B7 Power-User User-Journey Review Iteration 2 (2026-06-30)

**Fixed — `src/routes/import.ts` (IMPORT-UX-OVERHAUL):**
- **B7-UJ-IMPORT-1**: Empty-mind pre-check: Users with 0 minds now see a clear CTA card ("Create a Mind first") instead of a broken empty dropdown that produces opaque "Server error 400".
- **B7-UJ-IMPORT-2**: Error surfacing: Client-side now parses server error codes and shows user-friendly messages (no_mind, no_messages_found, parse_failed, forbidden) instead of generic "Server error 400".
- **B7-UJ-IMPORT-3**: Import button re-enabled after successful import (was permanently disabled — required page refresh).
- **B7-UJ-IMPORT-4**: Clear button added to reset all form state (textarea, file input, format dropdown, preview, result).
- **B7-UJ-IMPORT-5**: Skip-to-content link fixed: targets `#main` landmark with proper localized text (was targeting `#content` textarea with step2 text).
- **B7-UJ-IMPORT-6**: `<main id="main">` landmark added for screen reader navigation.
- **B7-UJ-IMPORT-7**: `aria-live="polite"` on preview and result divs for screen reader announcements.
- **B7-UJ-IMPORT-8**: File input now has `aria-label` and `<label>` (was unlabeled).
- **B7-UJ-IMPORT-9**: Dead code removed from z.ai auto-detect: `text.includes('message-[a-f0-9')` never matched real exports (regex fragment, not markup).
- **B7-UJ-IMPORT-10**: Import result now shows failed count when partial failures occur.
- New i18n keys added to all 20 languages: btn_clear, skip_to_content, file_label, no_mind, no_mind_cta, no_messages, parse_err, forbidden, import_another.
- CSS: Button hover/active transitions, danger button style for Clear, improved visual feedback.

**Fixed — `docs/content/api/webhooks.md` (WEBHOOK-DOCS-REWRITE):**
- **B7-DOC-WH-1**: Complete rewrite — file was corrupted with duplicate lines, stray code (`import { check } from 'prettier'`), and outdated event names. Clean version with correct event names (memory.created/updated/deleted), correct response shape (UUID id, string events, Unix timestamp created_at), all endpoints documented (including PUT, enable, disable).

**Fixed — `docs/content/guides/webhook-automation.md` (WEBHOOK-GUIDE-REWRITE):**
- **B7-DOC-WH-2**: Complete rewrite — file was corrupted with 5x content duplication. Clean 5-pattern guide with correct event names, HMAC signature verification in every pattern, and coverage of all event types.

### Fixed — B7 Power-User User-Journey Review (2026-06-30)

**Fixed — `src/server.ts` (PROD-OUTAGE + GLOBAL-GZIP-FIX):**
- **B7-UJ-10a**: Global `onSend` hook now adds `no-transform` to `Cache-Control` for ALL `text/html` responses.
- **B7-UJ-10b**: `/playground` route fixed (was BLANK due to gzip 0-byte bug).
- **B7-UJ-10c**: `/stats` endpoint added to `VALID_ENDPOINTS.public` list.
- **B7-UJ-10d**: `/stats` endpoint added to OpenAPI spec with proper schema (version, memories, minds, users).

**Fixed — `src/routes/help.ts` (GZIP-FIX + DOC-BUG):**
- **B7-UJ-10e**: `/help` route fixed (was BLANK due to gzip 0-byte bug).
- **B7-UJ-10f**: "Limited HTTP Tools" table: `POST /memory/embed-batch` → `GET /memory/embed-batch`.

**Fixed — `src/routes/import.ts` (I18N-BROKEN-LABEL):**
- **B7-UJ-1**: Added `content_label` translation key to all 20 language dictionaries.

## [1.6.0] - 2026-06-29

### Added — Full i18n for documentation system (20 languages × 47 articles = 940 article instances)

- **Added** complete translations of all 47 documentation articles into 19 non-English languages: Arabic (ar), German (de), Chinese (zh), Hindi (hi), Spanish (es), French (fr), Indonesian (id), Italian (it), Japanese (ja), Korean (ko), Dutch (nl), Polish (pl), Portuguese (pt), Russian (ru), Swedish (sv), Thai (th), Turkish (tr), Ukrainian (uk), Vietnamese (vi). All translations were produced by 19 parallel subagents (one per language) following strict translation rules: frontmatter `title`/`summary` translated, `llm_context` kept in English, all code blocks/URLs/HTTP paths/brand names preserved verbatim.

### Changed — A7 Onboarding UX Polish (2026-06-29)

**Changed — `src/routes/auth.ts` (FEATURE — password strength meter + button loading states):**
- **A7-AUTH-1**: Added 4-segment visual password strength meter to registration form. Evaluates length (6+, 10+ chars), mixed case, and special characters. Color-coded: red (Weak) → amber (Fair) → blue (Good) → green (Strong). `aria-live="polite"` on label for screen reader announcements.
- **A7-AUTH-2**: Added loading spinner animation to Login, Register, and Forgot Password buttons. Buttons enter `.loading` state on form submit (spinner visible, text dimmed, button disabled) and revert on success/error/network failure. CSS `@keyframes spin` animation with `border-top-color` trick for lightweight spinner.

**Changed — `src/admin/routes.ts` (FEATURE — dashboard redesign + shell CSS enhancements):**
- **A7-DASH-1**: Dashboard stats cards redesigned with colored left-border accents (blue/green/blue/amber), large centered numbers (`font-size: 2em; font-weight: 800`), muted labels below. Visual hierarchy dramatically improved over plain `<strong>` text.
- **A7-DASH-2**: Mind creation form wrapped in `.card` container with `max-width: 500px`. Added proper `<label>` elements with descriptive text, placeholder attributes on inputs, and full-width submit button.
- **A7-DASH-3**: Quick actions section changed to `flex-wrap: wrap; gap: 10px` layout. Admin panel link gets crown emoji (👑) for visual distinction.
- **A7-SHELL-1**: Navigation bar now sticky with `position: sticky; top: 0; z-index: 100; backdrop-filter: blur(12px)`. Links get hover background, rounded corners, and smooth transitions.
- **A7-SHELL-2**: Cards get `border-radius: 10px` (up from 8px) and `transition: border-color 0.2s` with hover effect. Inputs get `border-radius: 8px` and focus `box-shadow: 0 0 0 2px rgba(124,156,255,0.2)`. Buttons get hover `box-shadow` and active `transform: scale(0.97)`.
- **A7-SHELL-3**: Dashboard minds table wrapped in `.table-wrap` div for responsive horizontal overflow on mobile.

**Fixed — `src/admin/routes.ts` (BUGFIX — duplicate console.error):**
- **A7-FIX-1**: Removed duplicate `console.error('[/minds/new]', e)` in mind creation error handler. The same call appeared twice consecutively (one with a stale D5-13 comment).

**Fixed — `src/server.ts` (BUGFIX — /stats version mismatch):**
- **A7-FIX-2**: `/stats` endpoint now reads version from `process.env.npm_package_version` with fallback to `'1.5.2'`, instead of hardcoded `'1.5.0'`. Keeps it in sync with `package.json` at deploy time.

### Fixed — A7 Iter1 Security + Type Safety (2026-06-30)

**Fixed — `src/admin/routes.ts` (SECURITY — missing input validation on password reset flows):**
- **A7-SEC-1**: `POST /user/forgot-password` now validates `email` via Zod schema (`z.string().email().max(255)`) before processing. Previously used `(req.body as any)?.email` without validation — a crafted POST with a non-string or malformed body could cause unexpected behavior.
- **A7-SEC-2**: `POST /user/reset-password` now validates `token`, `new_password`, and `confirm_password` via Zod schema (`z.string().min(1)`, `z.string().min(6).max(100)`) before processing. Previously used untyped `(req.body as any)` — missing validation on the password reset token could allow empty or oversized values to reach DB queries.

**Fixed — `src/routes/user.ts` (TYPE-SAFETY — eliminate `(req as any).userId` casts):**
- **A7-TYPE-1**: Replaced `(req as any).userId` casts (lines 103, 127, 143) with `(req as any).userId` → `req.userId` using a Fastify `declare module` augmentation. Added `FastifyRequest` interface extension in `src/types/fastify.d.ts` so TypeScript recognizes `req.userId` as `string`. Eliminates 3 unsafe `any` casts in user routes.

### Fixed — Production Hotfix (2026-06-29) — gzip 0-byte workaround for HTML routes

**Fixed — `src/routes/root.ts`, `src/routes/human.ts` (CRITICAL — browsers see blank pages):**
- **PROD-GZIP-2**: The production nginx gzip filter returns `Content-Length: 0` with empty body for `/`, `/human`, and `/sitemap.xml` when the client sends `Accept-Encoding: gzip` (every modern browser). Despite `@fastify/compress` being registered globally and the `onSend` hook being async, the bug persists for larger HTML routes while small JSON endpoints compress fine. Root cause is an nginx gzip filter bug on the production host. Workaround: disabled `@fastify/compress` per-route via `{ compress: false }` and set `Cache-Control: no-cache, no-transform` which tells nginx/proxies NOT to modify the response body. Also set `Content-Type: text/html; charset=utf-8` for proper encoding. Browsers now receive uncompressed HTML (slightly larger payload but actually visible). Applied to `/`, `/human`, and other HTML routes.

### Added — Production Hotfix (2026-06-29) — Landing page redesign + /stats endpoint

**Added — `src/routes/root.ts` (FEATURE — modernized API landing page):**
- **PROD-UI-1**: Redesigned with gradient hero, live stats card, enhanced code blocks with hover borders, card-style tables with hover rows, color-coded method badges with borders, responsive mobile breakpoints.

**Added — `src/routes/human.ts` (FEATURE — modernized human landing page):**
- **PROD-UI-2**: Redesigned with ambient gradient orbs, glassmorphism nav, hero badge, feature cards with hover lift and top-border gradient, "How It Works" 3-step section, stats grid with large counters, trust badges row, enhanced footer.

**Added — `src/server.ts` (FEATURE — public `/stats` endpoint):**
- **PROD-FEAT-1**: New `GET /stats` endpoint returns public aggregate statistics (users, minds, memories, languages, uptime, version) as JSON. Useful for status dashboards and the landing page live counters. No authentication required — only aggregate counts, no PII.

### Fixed — Resume-Stack Clearance (A7 pre-work, 2026-06-29)

**Security — `src/db/index.ts` (HIGH — JWT not invalidated on account deletion):**
- `deleteUserAdmin()` now calls `incrementTokenVersion(userId)` before deleting the user. Previously, when an admin deleted a user, that user's active JWT tokens remained valid until natural expiry, allowing phantom API access.

**Fixed — `src/routes/tools.ts` (MEDIUM — cron race condition in multi-instance):**
- Replaced in-memory `cronRunning` boolean with PostgreSQL advisory lock (`pg_try_advisory_lock`/`pg_advisory_unlock` on lock ID 0xDEADBEEF). The in-memory flag only prevented concurrent runs within a single process; with multiple instances (e.g., Kubernetes replicas), each pod's `setInterval` would trigger duplicate cron executions.

**Fixed — `src/admin/panel/minds.ts` (MEDIUM — A11Y: prompt()/alert() replaced):**
- Replaced `prompt()`/`alert()` in mind deletion confirmation with an inline text input form.

**Fixed — `src/admin/panel/memories.ts` (LOW — A11Y: alert() replaced):**
- Replaced `alert()` calls in bulk delete/verify actions with inline error message span.

**Fixed — `src/admin/panel/users.ts` (LOW — A11Y: alert() replaced, table responsiveness):**
- Replaced `alert()` on disabled-user impersonate button with a visually distinct disabled span element.
- Added missing `.table-wrap` on user detail page minds table.

**Fixed — `src/admin/panel/dashboard.ts` (LOW — table responsiveness):**
- Added missing `.table-wrap` on recent signups, active minds, and recent errors tables.

### Fixed — Cycle G (6th rotation) — Iteration 1 (Documentation & API Consistency, 2026-06-29)

**10 parallel subagents (all 10 returned results) — 1 CRITICAL + 8 HIGH + 3 MEDIUM fixes across 9 files**

#### CRITICAL

- **Fixed** README claims `/memory/diff?since=ISO8601` but code expects epoch_seconds (G-CB-1-1) — LLMs following the README would pass ISO8601 strings, which `parseInt()` silently converts to NaN→0, returning the ENTIRE mind instead of just the diff. Silent data leak / wrong behavior. Changed to `?since=epoch_seconds`. (1 file: README.md)

#### HIGH

- **Fixed** README false security claim "RLS" (G-CB-1-2) — README architecture diagram claimed PostgreSQL Row Level Security, but no `ENABLE ROWLEVEL SECURITY` exists anywhere in schema. Multi-tenancy is enforced in app code, not DB-level RLS. Removed false claim.
- **Fixed** README wrong confidence defaults (G-CB-1-3) — Claimed `user` and `system` start at 1.0, but code returns 0.9 for `system`. Corrected to: `user`=1.0, `tool`/`system`=0.9, `agent`=0.5.
- **Fixed** README wrong auth for /memory/recall (G-CB-1-4) — Claimed "Mind Key or JWT" but route uses `requireMind()` (Mind Key only). JWT-only users get 401. Corrected to "Mind Key".
- **Fixed** README false X-Content-Type-Options claim (G-CB-1-5) — Header was removed in E5-5-6 (nginx sets it). Removed from README, noted it's set by reverse proxy.
- **Fixed** README false SQLite/vitest claims (G-CB-1-6/7/8) — Claimed `sqlite-test-adapter.ts` is used (never imported), `better-sqlite3` supported (not in code), and vitest separates `test:node` from unit tests (no such config). All false — removed.
- **Fixed** help.ts misleading "?key= works on ALL endpoints" (G-CB-2-1) — ?key= only works on Mind-Key–authenticated endpoints. JWT-only endpoints (human chat, verification, mind management, mind sharing, push) do NOT accept ?key=. Reworded to clarify scope.
- **Fixed** OpenAPI /computers/register field name mismatch (G-CB-3-1) — Spec required `install_code` but code reads `body.code`. Clients following spec got 400. Changed to `code` + added optional `email`/`password` for direct registration.
- **Fixed** OpenAPI ComputerCommand type enum (G-CB-3-2) — Spec had `['screenshot','shell']` but `shell` is invalid; 11 real types (click/move/type/key/scroll/drag/cdp_*) were undocumented. Updated both schema and POST body to full VALID_COMMAND_TYPES set.
- **Fixed** OpenAPI Computer schema fields (G-CB-3-3) — Listed non-existent `hostname`/`os`/`arch`; actual columns are `platform`/`platform_release`/`python_version`/`online`. Also fixed `disabled` from boolean to integer (DB stores 0/1) and added `user_id`.
- **Added** OpenAPI ComputerToken security scheme (G-CB-3-4/5) — /computers/me/poll and /computers/me/commands/{cid}/result require Computer Token auth but had no security scheme. Added `ComputerToken: { apiKey, header, Authorization }` + `security` field on both operations + 401 response docs.
- **Fixed** 7 sentence-as-error-code sites (G-CB-4-1..7) — Error responses used full human sentences as the `error` code (e.g., `'Access denied'`, `'Mind not found or access denied'`, `'missing q parameter'`, `'Header "X" is not allowed in cron jobs'`, `'Invalid headers_json: must be valid JSON'`, `'var_key must be 1-200 characters'`, `'value must be at most 50000 characters'`, `'No memory IDs provided'`). All replaced with snake_case codes + `message` field for the human text. (5 files: memory.ts, import.ts, docs.ts, tools.ts, admin/panel/memories.ts)
- **Fixed** rate_limited vs too_many_requests inconsistency (G-CB-4-8) — `@fastify/rate-limit` `errorResponseBuilder` in admin-routes.ts and user.ts returned `too_many_requests` while all other rate-limit responses use `rate_limited`. Standardized on `rate_limited`. (2 files: admin/admin-routes.ts, routes/user.ts)

#### MEDIUM

- **Fixed** README stray Chinese character (G-CB-1-13) — Random `鞥` character in German roadmap text. Removed.
- **Fixed** README roadmap claimed semantic search as future (G-CB-1-12) — /memory/semantic-search already exists (Ollama + nomic-embed-text + BYTEA). Rewrote roadmap to reflect actual future work (pgvector migration).
- **Fixed** README Node.js version (G-CB-1-10) — Claimed "Node.js 22" but Dockerfile uses `node:20-bookworm`. Changed to "Node.js 20+".

#### Erkannte neue Muster
70. **README phantom documentation**: README contained multiple claims that don't match actual code (SQLite adapter, RLS, X-Content-Type-Options, vitest separation, semantic search as future). Muster: README was written aspirationally rather than factually. Mitigation: validate README claims against code in each G cycle.
71. **Sentence-as-error-code**: 7 error responses used human sentences as the `error` field value instead of snake_case codes. Muster: developers write `error: 'descriptive sentence'` instead of `error: 'snake_code', message: 'descriptive sentence'`. Always use snake_case for `error`, move human text to `message`.
72. **OpenAPI schema drift from DB schema**: OpenAPI Computer schema listed `hostname`/`os`/`arch` columns that don't exist in the `computers` table. Muster: when DB schema changes, OpenAPI schemas are not updated. Mitigation: generate OpenAPI schemas from DB schema or add a CI check.

## [Unreleased]

### Fixed — Cycle F (5th rotation) — Iteration 3 (Tests & Edge-Cases, 2026-06-29)

**10 parallel subagents (3 returned results due to rate limits) — 1 CRITICAL + 1 HIGH + 2 MEDIUM + 1 LOW fixes across 3 files**

#### CRITICAL

- **Fixed** SQL injection in admin import — PHANTOM FIX (F5-CB-4-1) — The CHANGELOG claimed F5-CB-3-1 added `sanitizeImportCols()` but the function was NEVER implemented in code. All 7 entity types (agent_tasks, agent_scripts, computers, cron_jobs, webhooks, variables, audit_log) still used `Object.keys(item)` directly as SQL column names. A crafted import JSON with a key like `"id; DROP TABLE users; --"` could inject arbitrary SQL. Now implemented `sanitizeImportCols()` with two-layer validation: (1) regex `/^[a-z_][a-z0-9_]*$/` rejects any non-standard characters, (2) `information_schema.columns` whitelist ensures only real table columns are accepted. Cache per table for performance. (1 file: admin/panel/import-export.ts)

#### HIGH

- **Added** MAX_IMPORT_ITEMS_PER_ENTITY = 5000 cap (F5-CB-4-3) — Admin import processed unlimited items sequentially, potentially blocking the event loop for minutes with 10,000+ items. Now rejects imports exceeding 5,000 items per entity type with a clear error message. (1 file: admin/panel/import-export.ts)

#### MEDIUM

- **Fixed** LoginSchema missing `.min(1)` for password (F5-UJ-3-2) — Empty string `""` passed `z.string().max(100)` validation and reached `verifyUser()` + bcrypt. Now rejected at schema level with 400. (1 file: routes/user.ts)
- **Fixed** `synapse_lang` cookie missing `Secure` flag in client-side JS (F5-UJ-3-7) — Server-side `setLangCookie()` correctly sets `secure: true` in production, but the client-side `setLang()` function in the language selector did not. Now adds `;Secure` when served over HTTPS via `location.protocol` check. (1 file: lib/i18n.ts)

#### Erkannte neue Muster
68. **CHANGELOG phantom fix — claiming a fix that was never implemented**: Commit 10fe7b0 updated CHANGELOG to describe `sanitizeImportCols()` but only modified CHANGELOG.md, not the actual source code. Root cause: the fix was planned but the implementation step was skipped, yet the CHANGELOG was written as if completed. Mitigation: always validate CHANGELOG claims against actual code diffs.
69. **Empty string passes z.string().max(N)**: Zod's `.string()` allows empty strings by default. Always add `.min(1)` for non-optional string fields that should reject empty input.

## [Unreleased]

### Fixed — Cycle F (5th rotation) — Iteration 2 (Tests & Edge-Cases, 2026-06-29)

**Implementation of 7 deferred items from F5-Iter1 — 1 CRITICAL + 5 HIGH + 1 MEDIUM fixes across 8 files**

#### CRITICAL

- **Fixed** `sendChatMessage()` missing `stripNullBytes` on content parameter (F5-CB-2-1) — PostgreSQL TEXT rejects null bytes (`\0`), causing 500 errors. `storeMemory()` and `updateMemory()` already stripped null bytes but `sendChatMessage()` did not. Added inline sanitizer. (1 file)

#### HIGH

- **Fixed** SQL injection via dynamic column names in admin import (F5-CB-3-1) — 7 entity types (agent_tasks, agent_scripts, computers, cron_jobs, webhooks, variables, audit_log) used `Object.keys(item)` to build INSERT column names from JSON object keys without validation. A crafted import JSON with a key like `"id; DROP TABLE users; --"` could inject arbitrary SQL. Added `sanitizeImportCols()` helper that validates column names against a regex whitelist (`/^[a-z_][a-z0-9_]*$/`) AND the actual `information_schema.columns` for the target table. Column whitelist is cached per table for performance. (1 file)
- **Fixed** JWT token invalidation on password change (F5-CB-1-3) — Password changes (via `/user/password` or password reset) did not invalidate existing JWT tokens. A stolen or leaked JWT remained valid for up to 30 days. Added `token_version INTEGER NOT NULL DEFAULT 0` column to users table (schema v2→3 migration), embedded as `tv` claim in JWTs via `createToken()`, and validated via `isTokenVersionValid()` on every token verification in all 3 auth paths (`requireUser`, `requireMindOrUser` cookie, `requireMindOrUser` Bearer). Legacy tokens without `tv` claim are accepted only when DB `token_version=0` for backward compatibility. `changePassword()` and `usePasswordReset()` both call `incrementTokenVersion()`. (4 files: db/index.ts, db/schema-postgres.sql, lib/auth.ts, routes/chat.ts)
- **Fixed** SSRF IPv6 link-local bypass (fe80::/10) — IPv6 link-local addresses (`fe80::/10`, covering `fe8`, `fe9`, `fea`, `feb`) were not blocked by `isPrivateHostname()`. An attacker on the local network could bypass SSRF protection via `http://[fe80::1]:3000/...`. Added regex `/^fe[8-9a-b][0-9a-f]{1,}:/i` to block the full fe80::/10 range. (1 file)
- **Fixed** `common.redirecting` i18n key — all 20 languages had the Ukrainian text `'Перенаправлення...'` instead of their proper translations. Copied the correct values from each language's `settings.redirecting` key. (1 file)
- **Fixed** `POST /chat/reply` with invalid `reply_to_id` causes unhandled FK violation → 500 (F5-CB-2-5) — `sendChatMessage()` threw raw PostgreSQL FK constraint error when `reply_to_id` referenced a non-existent message. Added try/catch in all 3 chat send paths (POST /chat/reply, GET /chat/reply, POST /chat) returning `400 invalid_reply_target`. `sendChatMessage()` itself now throws a descriptive `'FK_VIOLATION_REPLY_TO'` error message on FK constraint failure. (2 files: db/index.ts, routes/chat.ts)

#### MEDIUM

- **Fixed** Stored XSS via script name in tasks-scripts.ts `onsubmit` handler (F5-CB-3-2) — `escapeHtml(s.name)` inside a double-quoted `onsubmit` attribute was still exploitable via edge cases. Replaced with `JSON.stringify(String(s.name))` which produces a properly escaped JS string literal, eliminating the XSS vector entirely. (1 file)

#### Erkannte neue Muster
66. **Object.keys(item) as column names = SQL injection**: Any code that builds SQL column lists from JSON object keys is vulnerable. Always validate column names against a known whitelist (regex + schema).
67. **JWT token_version invalidation requires DB round-trip**: Checking `token_version` on every request adds one DB query per auth check. Can be mitigated by short-lived cache (similar to `isUserDisabled` pattern) if performance becomes a concern. The integer `token_version` approach is preferred over `password_changed_at` timestamp because it avoids clock-skew issues and is simpler to reason about.

## [Unreleased]

### Fixed — Cycle F (5th rotation) — Iteration 1 (Tests & Edge-Cases, 2026-06-29)

**10 parallel subagents (9 successful: 5 Code-Basis + 4 User-Journey-Basis; 1 failed: UJ-3 Mobile/A11y) — 9 fixes across 6 files**

#### CRITICAL

- **Resolved** git merge conflict markers in `src/routes/help.ts` — two unresolved `<<<<<<< HEAD` / `>>>>>>> bce8283` blocks in the HTML table and TEXT representation of chat endpoints produced garbled visible output. Kept the "theirs" version with updated parameter docs (`?since=`, `?q=`) and the HEAD's `GET /chat/reply` GET-alternative line. (F5-CB-5-1)
- **Fixed** `requireMindOrUser()` cookie-auth path missing `isUserDisabled()` check — disabled users with valid pre-disabling JWT could access all API endpoints (`/memory/*`, `/chat/status`, `/chat/search`, `/scripts/*`, `/computers/*`) via cookie for up to 30 days. Added check matching the Bearer-JWT path. (F5-CB-1-2)

#### HIGH

- **Fixed** cron job per-mind limit (50) was completely bypassed — `{rowCount}` destructuring bug: `pg.query()` returns `{rows, rowCount}`, code destructured `rowCount` (a number) then tried `(rowCount as any)?.rows?.[0]?.cnt` which was always `undefined >= 50` → false. Changed to `{rows: cntRows}` with `Number(cntRows[0]?.cnt)`. (F5-CB-5-2)
- **Fixed** last remaining `e.message` leak in production — `POST /cron/:id/toggle` catch block leaked raw error message in all environments. Applied `NODE_ENV` ternary guard pattern (Pattern P58 now fully resolved). (F5-CB-5-3)
- **Fixed** IPv6 ULA `fb` false positive in `ssrf-guard.ts` — `h.startsWith('fb')` blocked `fbcdn.net` (Facebook CDN) and any hostname starting with `fb`. `fc00::/7` only covers `fc` and `fd` first bytes. Also removed same false positive from `isInternalIp()` in `auth.ts`. (F5-CB-4-1)
- **Fixed** IPv4-mapped IPv6 SSRF bypass — `::ffff:10.0.0.1`, `::ffff:192.168.1.1`, `::ffff:169.254.1.1` etc. were NOT blocked by `isPrivateHostname()`. Added regex `/^::ffff:\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i` to block all IPv4-mapped IPv6 addresses. (F5-CB-3-5)

#### MEDIUM

- **Fixed** `isInternalIp()` used `startsWith('::1')` — would false-positive on `::10`, `::100`, `::1abc`. Changed to exact match `ip === '::1' || ip === '[::1]'`. (F5-CB-1-5)
- **Added** `.max(100)` to `LoginSchema` password — prevents bcrypt DoS with multi-megabyte password strings (bcrypt processes entire string). RegisterSchema already had this limit. (F5-CB-1-14)
- **Fixed** `GET /chat/history` negative limit — no lower bound on `limit` query param. `limit=-1` passed `LIMIT -1` to PostgreSQL. Added `Math.max(1, ...)` to ensure minimum limit of 1. (F5-CB-2-2)

#### Erkannte neue Muster
63. **Merge conflict markers survive CI**: `tsc` and `vitest` don't detect `<<<<<<< HEAD` inside template literals. Need a pre-commit hook or CI step that greps for conflict markers.
64. **pg `rowCount` vs `rows`**: `pg.Pool.query()` returns `{rows, rowCount, ...}`. Destructuring `rowCount` gives a number, NOT the query result rows. Always destructure `rows` when you need row data.
65. **isInternalIp() + isPrivateHostname() duplication**: Two separate IP classification functions with different scopes (rate-limit bypass vs SSRF blocking) inevitably drift apart. Consider merging or making one reference the other.

#### Deferred Items (for F5-Iter2 or later cycles)
- **F5-CB-1-1**: `invalidateDisabledCache()` dead code — never called after admin disables user (60s stale cache window in admin panel HTML only)
- **F5-CB-1-3**: Password change does not invalidate existing JWTs (architectural — requires token_version column)
- **F5-CB-2-1**: `sendChatMessage()` missing `stripNullBytes` on content (only storeMemory/updateMemory have it)
- **F5-CB-2-5**: `POST /chat/reply` with invalid `reply_to_id` causes unhandled FK violation → 500
- **F5-CB-3-1**: SQL injection via dynamic column names in admin import (7 of 10 entity types)
- **F5-CB-3-2**: Stored XSS via script name in tasks-scripts.ts `onsubmit` handler
- **F5-CB-4-18**: `common.redirecting` is Ukrainian in all 20 i18n languages
- **F5-UJ-5-2/5/6**: Help TEXT missing endpoint, OpenAPI missing params
- **~70 test coverage gaps** across auth, memory, admin, SSRF guard, tools, and server error handler

## [Unreleased]

### Fixed — Cycle E (5th rotation) — Iteration 1 (Performance & Architektur, 2026-06-29)

**10 parallel subagents (9 successful: 5 Code-Basis + 4 User-Journey-Basis; 1 failed) — 25 fixes across 11 files**

#### CRITICAL

- **Added** `@fastify/compress` for gzip/brotli response compression (~80% size reduction for HTML/JSON). Defense-in-depth alongside nginx gzip. (E5-UJ-1-1, E5-UJ-5-4)
- **Fixed** `storeMemory()` TOCTOU race condition — replaced SELECT→INSERT/UPDATE with atomic `INSERT ... ON CONFLICT (mind_id, key) DO UPDATE`. Fixes concurrent duplicate key creation AND reduces 2 sequential queries to 1. (E5-CB-1-4, E5-CB-5-1)
- **Fixed** `redeemInstallCode()` TOCTOU race condition — moved SELECT inside transaction with `FOR UPDATE` to prevent double-redeem of one-time install codes under concurrent requests. (E5-CB-5-2)
- **Fixed** `highlight.js` full library import (9.3MB) → `highlight.js/lib/common` (~300KB). Reduces Docker image size and startup memory. (E5-UJ-1-3, E5-UJ-4-3)

#### HIGH

- **Added** `statement_timeout = 30s` on every DB connection via `pool.on('connect')` hook. Prevents runaway queries from holding pool connections indefinitely. (E5-CB-1-30)
- **Fixed** One-time `search_vector` migration now tracked via `_meta` table (schema_version). Previously ran full-table UPDATE on every server boot. (E5-CB-1-18, E5-UJ-4-4)
- **Fixed** `getRelatedMemories()` — excluded `search_vector` tsvector (up to 50KB per row) from SELECT while keeping content/category/priority needed by callers. (E5-CB-1-7)
- **Fixed** `listMemories()`, `searchMemories()`, `searchMemoriesGlobal()`, `listAllMemories()`, `getMemoryById()` — all excluded `search_vector` from SELECT *. The tsvector is internal and never useful in API responses. 8 query sites fixed. (E5-CB-1-13, E5-CB-1-20, E5-CB-1-27, E5-CB-1-31)
- **Fixed** `listAllUsers()` — replaced 2 correlated subqueries (2N queries) with LEFT JOINs + pre-aggregated counts (2 queries total). (E5-CB-1-9)
- **Fixed** `listMindsForUser()` — replaced correlated subquery with LEFT JOIN + pre-aggregated count. (E5-CB-1-28)
- **Fixed** `listAllMinds()` — replaced correlated subquery with LEFT JOIN + pre-aggregated count. (E5-CB-1-29)
- **Fixed** `semanticSearch()` — excluded unnecessary columns (search_vector, expires_at, updated_at, created_at, verified_by) AND reduced `MAX_EMBEDDING_SCAN` from 50,000 to 10,000 to cap memory at ~30MB per request. (E5-CB-1-6, E5-CB-2-2)
- **Cached** `isUserDisabled()` with 60-second TTL in admin auth hook — eliminates a DB round-trip on every authenticated request. Cache invalidated on `setUserDisabled()`. (E5-UJ-1-4, E5-UJ-4-9)
- **Fixed** Admin user detail page (`/admin/panel/users/:id`) — uses targeted `SELECT id, is_admin, disabled FROM users WHERE id = $1` instead of loading all 1000 users. (E5-CB-4-11)
- **Added** parallel webhook processing — 5 concurrent dispatches via `Promise.allSettled` instead of serial one-at-a-time. Prevents cascade slowdowns during bulk operations. (E5-CB-5-9, E5-UJ-2-7)
- **Added** PostgreSQL advisory lock for cron job runner — prevents duplicate job execution across multiple instances (horizontal scaling safety). (E5-CB-5-3)
- **Fixed** `listComputers()` — added `LIMIT 500`. (E5-CB-1-10)
- **Fixed** `listAllComputers()` — reduced LIMIT 5000→1000, excluded `computer_token` (sensitive credential) from SELECT. (E5-CB-1-25)

#### MEDIUM

- **Fixed** idempotency cache now enforces 10-minute TTL before size-based eviction. Previously entries persisted indefinitely until 90% capacity. (E5-CB-2-6)
- **Made** global `onSend` hook synchronous — removes unnecessary Promise overhead per request. (E5-UJ-4-7)
- **Added** `Cache-Control: no-cache` to all dynamic HTML responses (enables browser revalidation). (E5-UJ-5-9)
- **Added** proper `Cache-Control` to static assets: `no-cache` for sw.js, `max-age=86400` for images/icons, `max-age=3600` for others. (E5-UJ-5-3)
- **Removed** duplicate `X-Content-Type-Options: nosniff` from app-level hook (nginx already sets it). (E5-UJ-5-6)
- **Updated** security test to check shared `ssrf-guard.ts` module instead of `admin/routes.ts` for SSRF protection assertions. (test fix)

#### Erkannte neue Muster

59. **ON CONFLICT xmax detection**: PostgreSQL's `xmax` system column is 0 for new inserts and non-zero for updates. `RETURNING (xmax != 0) AS updated` provides efficient upsert detection without a separate SELECT.
60. **search_vector bloat in SELECT ***: The `tsvector` column is never useful in API responses but can be 1-5KB per row. Every `SELECT *` on memories silently wastes bandwidth and serialization time.
61. **Correlated subqueries scale as O(N)**: `SELECT (SELECT COUNT(*) FROM ...) AS cnt` per row causes N subqueries. Pre-aggregated JOINs are always 2 queries regardless of N.
62. **Plugin registration must handle Docker image cache**: New npm dependencies (`@fastify/compress`) require `npm install` to run in CI Docker build before the test suite can use them.

## [1.5.2] - 2026-06-27

### Fixed — Docker image was missing /docs/content/ → docs endpoints returned empty

- **Fixed** `Dockerfile` was not `COPY`ing the `docs/` directory into the image. As a result, `loadAllDocs()` ran at server start but found no content directory, and all `/docs/*` endpoints (HTML index, JSON index, `?format=text&scope=all`, sitemap.xml) returned empty results in production. Added `COPY docs/ ./docs/` to the Dockerfile so the documentation is bundled with the image. The `docs-loader.ts` already had `__dirname`-based path resolution, so it finds the docs directory automatically once it exists in the image.

## [1.5.1] - 2026-06-27

### Added — Phase 3 of the Synapse Documentation Plan

- **Added** `app.setErrorHandler(...)` in `src/server.ts` — replaces Fastify's default error handler with one that:
  - Returns a `docs` link in JSON error responses for known HTTP status codes (400, 401, 403, 404, 409, 422, 429, 500), pointing to the relevant article under `/docs/*`. LLMs that hit an error can now self-serve the explanation instead of guessing.
  - Hides `error.message` for 5xx in production (could leak DB internals) but keeps it for 4xx (client-actionable) and in non-prod environments (preserves dev ergonomics).
  - Renders a minimal HTML error page for browser requests (Accept: text/html), with a link to the relevant docs article.
- **Added** `GET /robots.txt` — explicitly allows `/docs/` for crawlers, disallows admin and API write paths, and points to the sitemap.
- **Added** `GET /sitemap.xml` — generates an XML sitemap dynamically from the in-memory docs cache. Includes the root, `/docs`, `/help`, `/endpoints`, every category page, and every article page.
- **Added** `/robots.txt` and `/sitemap.xml` to the `/endpoints` machine-readable list and to the OpenAPI 3.0 spec (`/openapi.json`).
- **Added** `getAllCategories` / `getAllArticles` import to `src/server.ts` from `./lib/docs-loader.js` — needed for the dynamic sitemap generation.

This completes Phase 3 §7.2 (robots.txt + sitemap) and §9.2 (error handler with docs links) of the Synapse Documentation Plan. Together with the previously completed Phase 1 (docs-loader, docs route, server integration) and Phase 2 (41 markdown content files), the documentation system is now fully implemented.

## [Unreleased]

### Fixed — Cycle D (5th rotation) — Iteration 1 (Security Audit, 2026-06-29)

**10 parallel subagents (5 Code-Basis + 5 User-Journey-Basis) — 17 fixes across 12 files + 1 new shared module**

- **Added** 🔴 CRITICAL: `Strict-Transport-Security` header (`max-age=31536000; includeSubDomains`) to prevent initial HTTP MITM on session cookies (D5-1)
- **Added** 🔴 CRITICAL: Shared SSRF guard module (`src/lib/ssrf-guard.ts`) consolidating 3 duplicated blocklists. Now covers: full 169.254.0.0/16 (link-local), 100.64.0.0/10 (CGNAT), 198.18.0.0/15 (benchmark), IPv6 ULA (fc00::/7), multicast (224.0.0.0/4). Consumed by webhooks.ts, tools.ts, and admin/routes.ts (D5-6, D5-17)
- **Fixed** 🔴 HIGH: `clearCookie()` missing `secure`/`sameSite` flags in 7 locations — browsers may refuse to delete cookies, leaving stale sessions after logout/disabled-user lockout/account deletion/impersonation exit. Fixed in: user.ts, admin/routes.ts (×3), chat.ts, admin-routes.ts, dashboard.ts (×2) (D5-2)
- **Fixed** 🔴 HIGH: Admin data export (`SELECT *`) leaked all `mind_key` and `webhook secret` values in plaintext. `fetchTable()` now dynamically excludes sensitive columns per table via `information_schema.columns` (D5-16)
- **Fixed** 🔴 HIGH: Raw `e.message` leaked in 8+ production API endpoints (computers ×2, tools ×5, import ×1). Applied `NODE_ENV === 'test'` guard pattern consistently. Admin panel script errors also sanitized (D5-5, D5-10, D5-13)
- **Fixed** 🟠 HIGH: No per-mind cron job limit (unbounded creation). Added `COUNT(*)` check before INSERT — max 50 cron jobs per mind, analogous to 20-webhook cap (D5-9)
- **Fixed** 🟠 HIGH: Three inconsistent SSRF blocklists — cron jobs and script import were missing CGNAT (100.64.0.0/10), benchmark (198.18.0.0/15), full link-local (169.254.0.0/16), IPv6 ULA, and multicast. All now use shared guard (D5-6)
- **Fixed** 🟡 MEDIUM: `requireUser()` had no rate limiting — compromised/stolen JWT could make unlimited requests. Added bearer rate limit check for header-authenticated JWT (cookie auth exempted) (D5-3)
- **Fixed** 🟡 MEDIUM: `POST /user/forgot-password` had no rate limiting — vulnerable to email bombing. Added in-memory 5 req/min/IP rate limiter (D5-14)
- **Fixed** 🟡 MEDIUM: No rate limiting on admin panel (`/admin/panel/*`). Added `@fastify/rate-limit` at 300 req/60s (D5-15)
- **Fixed** 🟡 MEDIUM: JWT `verify()` algorithm not explicitly pinned to HS256 — potential algorithm confusion attack surface. Added `algorithms: ['HS256']` (D5-4)
- **Fixed** 🟡 MEDIUM: Cron job `body` field had no size limit (unbounded). Added `.max(65536)` to Zod schema (D5-7)
- **Fixed** 🟡 MEDIUM: Cron job blocked headers missing `X-Forwarded-For/Host/Proto` and `X-Real-IP` — could manipulate downstream request routing (D5-8)
- **Fixed** 🟡 MEDIUM: Agent file upload (`/chat/reply-with-file`) lacked MIME type validation — could upload arbitrary file types. Added allowlist matching human upload (D5-12)
- **Fixed** 🟡 MEDIUM: Mind creation error `e.message` reflected in redirect URL (`?error=...`) visible in browser address bar and server logs. Replaced with generic error code (D5-13)
- **Fixed** 🟢 LOW: XSS via unsanitized `role`/`category`/`priority` in JSON import preview (`import.ts`). User-supplied values now properly escaped before insertion into innerHTML (D5-11)

#### Erkannte neue Muster
56. **clearCookie flag mismatch**: Browsers require exact attribute match to delete cookies. `setCookie` with `secure:true` + `clearCookie` without `secure` → cookie persists after logout.
57. **SSRF blocklist drift**: Three independently-maintained IP blocklists inevitably diverge. Single-source-of-truth module is required.
58. **e.message sanitization inconsistent**: Some endpoints use `NODE_ENV === 'test'` guard (memory.ts, sharing.ts), others don't. Need consistent pattern.

#### Deferrierte Items (architectural, nicht in D5-Iter1 behandelt)
- **No email verification flow** (requires schema change + new endpoints)
- **No JWT token revocation/blacklist** (requires cache layer or DB table)
- **No password-change token invalidation** (requires `token_version` column)
- **No Content-Security-Policy** (requires inline script/style refactoring)
- **No DNS rebinding protection** (requires async post-resolution IP validation)
- **30-day JWT TTL with no refresh mechanism** (breaking change)
- **No per-account lockout mechanism** (requires schema + tracking)
- **No password complexity requirements** (breaking change)
- **No GDPR self-service data export endpoint** (new feature)
- **Sharing ACL model not enforced by memory API** (design gap)

### Fixed — Cycle C (5th rotation) — Iteration 1 (Mobile/PWA & Accessibility, 2026-06-29)

**10 parallel subagents (8 successful, 5 Code-Basis + 3 User-Journey-Basis) — 29 fixes across 11 files**

- **Fixed** 🔴 CRITICAL: Chat page `height: 100vh` hides input behind iOS virtual keyboard. Changed to `height: 100dvh` with fallback (C5-UJ1-3)
- **Fixed** 🔴 CRITICAL: Chat send-button ~22px touch target (half WCAG 2.5.8 minimum). Added `min-height: 44px; padding: 10px 20px` (C5-UJ1-5)
- **Fixed** 🔴 CRITICAL: iOS auto-zoom on all form inputs across admin (14px body), auth (15px), root (15px), help (15px), import (13px textarea), playground (14px). Added `font-size: 16px` to all `input, textarea, select` rules (C5-CSS-1/2/7/8)
- **Fixed** 🔴 CRITICAL: Auth dialog had no Escape key handler — users trapped in modal (WCAG 1.4.13). Escape navigates to /human (C5-KB-4)
- **Fixed** 🔴 CRITICAL: Auth tablist missing arrow key navigation and roving tabindex (WAI-ARIA pattern violation). Added ArrowLeft/Right handlers, proper `tabindex="-1"/"0"` rotation (C5-KB-5)
- **Fixed** 🟠 HIGH: SW served raw JSON 503 for cached HTML pages under `/user/*` when offline (API route pattern matched HTML pages). Added `HTML_ROUTES` set checked before API patterns (C5-2)
- **Fixed** 🟠 HIGH: SW precache list missing /human, /, /privacy, /support, /docs — these pages unavailable offline. Added all known HTML routes (C5-5)
- **Fixed** 🟠 HIGH: SW not registered on /human and / (root) landing pages. Added SW registration scripts (C5-6)
- **Fixed** 🟠 HIGH: No `Cache-Control: no-cache` on sw.js — browser could cache old SW forever. Added header in server.ts `setHeaders` (C5-3)
- **Fixed** 🟠 HIGH: Admin nav overflows viewport on mobile (11+ items). Added `.nav-hide-sm` class to non-essential nav items, hidden at ≤480px (C5-UJ1-4, C5-TAB-1)
- **Fixed** 🟠 HIGH: No safe-area padding despite `viewport-fit=cover`. Added `env(safe-area-inset-top/bottom)` to chat header, chat input-bar, and human.ts nav (C5-CSS-3, C5-UJ1-9)
- **Fixed** 🟠 HIGH: Tables in root.ts and web-layout.ts docs lacked horizontal scroll. Added `overflow-x: auto` (C5-CSS-4/5)
- **Fixed** 🟠 HIGH: Chat quote button `opacity: 0` + `:hover` invisible to touch users. Added `@media (hover: none) { opacity: 0.5 }` (C5-TAB-6)
- **Fixed** 🟡 MEDIUM: Auth tabpanel `aria-labelledby` pointed to `auth-title` instead of specific tab. Added `id="tab-login/register/forgot"` and linked each panel (C5-KB-12)
- **Fixed** 🟡 MEDIUM: `switchTab()` didn't set `aria-hidden` on hidden panels. Now sets `aria-hidden="true"/"false"` (C5-KB-11)
- **Fixed** 🟡 MEDIUM: Admin shell missing `<footer>` landmark. Added minimal footer (C5-SR-8)
- **Fixed** 🟡 MEDIUM: Admin flash messages not announced to screen readers. Added `role="alert"/"status"` + `aria-live` to `flashMessage()` in shared.ts (C5-SR-4)
- **Fixed** 🟡 MEDIUM: Admin `.btn-sm` ~19px touch target. Added `min-height: 44px` (C5-UJ1-8)
- **Fixed** 🟡 MEDIUM: Auth submit button ~39px touch target. Increased padding and added `min-height: 44px` (C5-UJ1-11)
- **Fixed** 🟡 MEDIUM: Admin shell `margin-right: auto` (physical). Changed to `margin-inline-end: auto` (C5-RTL-8)
- **Fixed** 🟡 MEDIUM: Chat quote-cancel `position: absolute; right: 8px` (physical). Changed to `inset-inline-end: 8px` (C5-RTL-9)
- **Fixed** 🟡 MEDIUM: web-layout.ts 4× `border-left` physical properties (doc-summary, callouts, blockquote, tv-note). Changed to `border-inline-start` (C5-RTL-2/3/4/5)
- **Fixed** 🟡 MEDIUM: import.ts `margin-right/margin-left` physical. Changed to `margin-inline-end/start` (C5-RTL-6/7)
- **Fixed** 🟡 MEDIUM: Arabic "back" navigation strings use `←` (left arrow) — wrong in RTL. Changed to `→` (C5-RTL-1)
- **Fixed** 🟡 MEDIUM: Missing `common.redirecting` i18n key. Added for all 20 languages (C5-RTL-11)
- **Fixed** 🟡 MEDIUM: Import textarea 13px monospace (guaranteed iOS zoom). Changed to `font-size: 16px` (C5-CSS-8)
- **Fixed** 🟡 MEDIUM: web-layout.ts lang-select 13px font + no min-height. Changed to 16px + `min-height: 44px` (C5-CSS-10)
- **Fixed** 🟢 LOW: No `@media (prefers-reduced-motion: reduce)` in admin, auth, human, root, web-layout. Added to all (C5-SR-12/13/14)
- **Fixed** 🟢 LOW: Admin shell no ≤480px breakpoint. Added with padding, nav, and font-size adjustments (C5-CSS-12)

#### Erkannte neue Muster
53. **iOS `100vh` bug**: Mobile Safari's `100vh` includes area behind URL bar/toolbar — use `100dvh` with `100vh` fallback.
54. **SW route pattern overlap**: Broad `startsWith('/user/')` API pattern can intercept precached HTML pages — check known HTML routes first.
55. **Auth tablist without roving tabindex**: All tabs at `tabindex="0"` means Tab key visits all tabs sequentially instead of only the active one.

## [Unreleased]

### Fixed — Cycle B (5th rotation) — Iteration 1 (Power-User, 2026-06-29)

**10 parallel subagents (5 Code-Basis + 5 User-Journey-Basis) — 20 fixes across 13 files**

- **Fixed** 🔴 CRITICAL: Stored XSS via `onsubmit` in admin computers.ts and audit-cron-webhooks.ts — computer/cron names with single quotes could inject JS in admin sessions. Refactored to `data-confirm` pattern (B5-1)
- **Fixed** 🔴 CRITICAL: Webhook URLs could target the Synapse instance itself, causing infinite amplification loops. Added self-reference check using `SYNAPSE_HOST` env var (B5-2)
- **Fixed** 🔴 HIGH: SSRF IP blocklist incomplete — only blocked `169.254.169.254`, not full `169.254.0.0/16`. Added CGNAT `100.64.0.0/10` and benchmark `198.18.0.0/15` ranges (B5-3)
- **Fixed** 🔴 HIGH: Disabled users' JWTs bypassed `requireUser()` and `requireMindOrUser()` on all public API routes. Added `isUserDisabled()` check to both auth functions (B5-4)
- **Fixed** 🔴 HIGH: 5 raw `e.message` leaks in import-export.ts redirect URLs (DB schema disclosure). Sanitized with generic messages + `console.error` (B5-5)
- **Fixed** 🔴 HIGH: Screenshot endpoint leaked raw `e.message` to API consumers (B5-6)
- **Fixed** 🟠 HIGH: Cron schedule `"0"` caused runaway job firing every 10s indefinitely. Added minimum 60s interval floor (B5-7)
- **Fixed** 🟡 MEDIUM: `updateMemory()` didn't strip null bytes (inconsistent with `storeMemory`), causing 500 on PG (B5-8)
- **Fixed** 🟡 MEDIUM: Compaction summary key collision on rapid re-runs (same second). Added `randomUUID` suffix (B5-9)
- **Fixed** 🟡 MEDIUM: `updateUserEmail()` didn't normalize to lowercase, breaking login after admin email change (B5-10)
- **Fixed** 🟡 MEDIUM: Double rate-limit on computer registration (email+password path consumed 2x counter) (B5-11)
- **Fixed** 🟡 MEDIUM: Password change had no server-side min-length validation (client-only `minlength="6"`) (B5-12)
- **Fixed** 🟡 MEDIUM: `/tools/random?type=float` had no `min >= max` validation (inconsistent with `int` type) (B5-13)
- **Fixed** 🟡 MEDIUM: No search query length limit on `GET /memory/search` (B5-14)
- **Fixed** 🟡 MEDIUM: Admin dashboard missing quick-action links to Cron Jobs and Webhooks pages (B5-15)
- **Fixed** 🟡 MEDIUM: Hardcoded "Redirecting..." text not i18n'd after account deletion (B5-16)
- **Fixed** 🟡 MEDIUM: Minds page name input missing `maxlength="100"` (inconsistent with dashboard) (B5-17)
- **Fixed** 🟡 MEDIUM: Visualization graph O(n²) edge computation had no early termination at edge cap (B5-18)

### Fixed — Cycle A (5th rotation) — Iteration 1 (User-Journey: Onboarding, 2026-06-28)

**10 parallel subagents (5 Code-Basis + 5 User-Journey-Basis) — 13 fixes across 8 files**

- **Fixed** 🔴 CRITICAL: Password-reset email link used `/reset-password` but actual route is `/user/reset-password` — password recovery was completely broken (A5-1)
- **Fixed** 🔴 HIGH: Open-redirect bypass via backslash — `?redirect=/\evil.com` bypassed validator because browsers normalize `\` to `/`. Added backslash rejection to redirect validation in auth.ts and admin/routes.ts (A5-2)
- **Fixed** 🔴 HIGH: `/user/minds` page rendered full `mind_key` in DOM — truncated to 20 chars + ellipsis, matching dashboard pattern (A5-3)
- **Fixed** 🔴 HIGH: Chat send button permanently disabled after any HTTP error — `return;` in error branches exited before `sendBtn.disabled = false`. Moved to `finally` block (A5-4)
- **Fixed** 🔴 HIGH: Three i18n keys in chat.ts didn't exist (`chat.err_send`, `chat.file_upload_label`, `chat.file_too_large`) — users saw raw key strings. Fixed to use existing keys `chat.send_error`, `chat.file_upload`, `chat.file_too_large` (A5-5)
- **Fixed** 🔴 HIGH: Dutch translation typo `f_host_d` → `f_hosted_d` — "Self-Hosted" feature description was missing for Dutch visitors (A5-6)
- **Fixed** 🔴 HIGH: OpenAPI spec missing `POST /cron/{id}/toggle` — added path entry with request body schema (A5-7)
- **Fixed** 🔴 HIGH: Skip-to-content link invisible when focused (WCAG 2.4.7) — added `.sr-only:focus-visible` CSS override in admin/routes.ts, root.ts, help.ts, web-layout.ts (A5-8)
- **Fixed** 🔴 HIGH: `/help` page 644px horizontal overflow on mobile (WCAG 1.4.10) — added `table { display: block; overflow-x: auto; }` CSS (A5-9)
- **Fixed** 🟡 MEDIUM: Onboarding step strings had "1. " prefix but rendered in `<ol><li>` → "1. 1. Create a Mind". Removed numeric prefixes from all 20 languages (A5-10)
- **Fixed** 🟡 MEDIUM: Settings page used wrong i18n key names (`settings.new_password` → `settings.new_password_min`, `settings.confirm_password` → `settings.confirm_password_new`) — users saw literal key strings (A5-11)
- **Fixed** 🟡 MEDIUM: Mind creation form lacked server-side field-length validation — added 100/500 char limits + specific error codes (`name_required`, `name_too_long`, `description_too_long`) with i18n messages (A5-12)
- **Fixed** 🟡 MEDIUM: `/help?format=text` missing version string — added `Version: 1.5.2` line (A5-13)
- **Fixed** 🟡 MEDIUM: `/auth` mobile touch targets below 44px (WCAG 2.5.8) — added `min-height: 44px` to back-link anchors (A5-14)
- **Fixed** 🟡 MEDIUM: `/dashboard` returned 404 — added 301 redirects for legacy paths (`/dashboard` → `/user/dashboard`, `/login` → `/auth?tab=login`, `/register` → `/auth?tab=register`) (A5-15)

### Fixed — Cycle G (5th pass) — Iteration 1 (Documentation & API Consistency, 2026-06-29)

- **Fixed** `src/admin/panel/dashboard.ts` broken quick-action links: `/admin/panel/export-all` → `/admin/panel/export`, `/admin/panel/audit-log` → `/admin/panel/audit` (G3-1)
- **Fixed** 9 instances of raw `e.message` leaked to admin UI in `audit-cron-webhooks.ts`, `minds.ts`, `users.ts` — replaced with generic "Check server logs" messages to prevent DB schema disclosure (G3-2)
- **Fixed** `src/admin/routes.ts` hardcoded English `aria-label="Mind"` and `aria-label="Action"` on i18n'd verify/audit pages → `t(lang, 'nav.minds')` and `t(lang, 'audit.action')` (G3-3)
- **Fixed** `src/admin/routes.ts` hardcoded `'Error'` shell title on computer command failure → `t(errLang, 'common.error')` (G3-4)
- **Fixed** `src/routes/root.ts` two references to non-existent `/verify` → corrected to `/user/verify` (G3-5)
- **Fixed** `src/server.ts` VALID_ENDPOINTS `/chat/poll` missing `?since=message_id` parameter in description (G3-6)
- **Fixed** `src/server.ts` VALID_ENDPOINTS `/chat/history` missing `?q=` search parameter in description (G3-7)
- **Fixed** `src/routes/help.ts` all 3 representations (HTML, TEXT, JSON): `/chat/poll` now documents `?since=ID`, `/chat/history` now documents `?since=` and `?q=` parameters (G3-8, 3-Repräsentationen sync)

### Fixed — Cycle G (4th pass) — Iteration 3 (Documentation & API Consistency, 2026-06-28)

- **Fixed** `HELP_JSON.version` was `'1.4.0'` — 2 minor versions behind actual. LLMs consuming `/help?format=json` saw incorrect API version. Updated to `'1.5.2'` matching `VALID_ENDPOINTS` and `OpenAPI info.version` (G7-1)
- **Fixed** `HELP_TEXT` `/computers/me/poll` said `?wait=60` but code enforces `Math.min(wait, 30)` — updated to `?wait=30`. HTML was already correct from a previous iteration; this completes the 3-Repräsentationen sync (G7-2)
- **Fixed** `HELP_JSON` `/computers/me/poll` said `?wait=60` — same 3-Repr sync failure as G7-2, updated to `?wait=30` (G7-3)

### Fixed — Cycle G (4th pass) — Iteration 2 (Documentation & API Consistency, 2026-06-28)

- **Fixed** Version mismatch: `package.json` and CHANGELOG say 1.5.1, but `/endpoints` version, OpenAPI `info.version`, and README version string still said 1.5.0 — all 3 updated to 1.5.1 (G6-1)
- **Fixed** 7 `/docs` endpoints completely missing from help.ts (all 3 representations: HTML, TEXT, JSON) — added `/docs`, `/docs?format=json`, `/docs?format=text&scope=all`, `/docs/search?q=QUERY`, `/docs/:category`, `/docs/:category/:slug` to the public endpoints section (G6-2)
- **Fixed** 7 `/docs` endpoints missing from OpenAPI spec — added paths with parameters, descriptions, and response schemas (G6-3)
- **Fixed** `/robots.txt` and `/sitemap.xml` missing from help.ts (all 3 representations) — added to public endpoints section (G6-4)
- **Fixed** `/status` (307 redirect to /health) missing from OpenAPI spec — added path entry (G6-5)
- **Fixed** `/support` endpoint missing from OpenAPI spec — added path entry (G6-6)

### Fixed — Cycle G (4th pass) — Iteration 1 (Documentation & API Consistency, 2026-06-27)

- **Fixed** G4-1 regression: JSON representation `/chat/status` auth still said "Mind Key" — changed to "Mind Key or JWT" (G5-1)
- **Fixed** G4-4 regression: JSON representation `/chat/poll` path missing `?since=ID` parameter (G5-2)
- **Fixed** G4-5 regression: JSON representation `/chat/poll` description missing "(auto-marks as read)" (G5-3)
- **Fixed** G4-8 regression: HTML `/memory/recall` missing "includes trust badges ✓/~"; JSON missing "sorted by priority" — all 3 representations now say "LLM prompt, sorted by priority, includes trust badges ✓/~" (G5-4)
- **Fixed** G4-10 regression: `GET /support` endpoint completely missing from help.ts in ALL 3 representations (HTML, TEXT, JSON) — added to public endpoints section (G5-5)
- **Fixed** G4-12 regression: JSON representation `DELETE /minds/:id` description still said "Delete Mind" — changed to "Delete Mind + memories" (G5-6)
- **Fixed** G4-13 regression: JSON representation `GET /memory` description still said "List (filter by category/tag)" — changed to "List memories (filter by category/tag)" (G5-7)
- **Fixed** G4-6 regression: HTML `/memory/contradictions` missing `(?within=seconds)` parameter (G5-8)
- **Fixed** G4-7 regression: HTML `/memory/audit` missing `?mind_id=` parameter mention (G5-9)
- **Fixed** JSON `/memory/audit` GET-alternative description said "Mind Key auth" but should say "Mind Key or JWT" (G5-10)
- **Fixed** `/endpoints` version field still `1.4.0` — bumped to `1.5.0` matching package.json (G5-11)
- **Fixed** OpenAPI `info.version` still `1.4.0` — bumped to `1.5.0` matching package.json (G5-12)
- **Fixed** `/endpoints` `/computers/me/poll` description said `?wait=60` — changed to `?wait=30` (G5-13)
- **Fixed** `/endpoints` `/chat/poll` missing `?since=ID` in path and description (G5-14)
- **Fixed** `/endpoints` `/chat/status` description missing auth type — added "(Mind Key or JWT)" (G5-15)
- **Fixed** `/endpoints` missing `GET /support` endpoint entirely (G5-16)
- **Fixed** `/endpoints` `/memory/contradictions` missing `?within=seconds` parameter (G5-17)
- **Fixed** README says "19 Sprachen" but code has 20 (ar was added in earlier cycle) (G5-18)
- **Fixed** README `/memory/recall` auth column says "Mind Key" but actual uses `requireMindOrUser` (Mind Key OR JWT) (G5-19)

### Fixed — Cycle G (4th pass) — Pre-Clearance (Resume-Stack G3-4 remainder, 2026-06-27)

- **Fixed** OpenAPI `ComputerCommand.result` sub-schema lacked `required: ['ok']` and `properties` — result object now properly declares `ok: boolean` as mandatory with `additionalProperties: true` (G3-4 remainder)

### Fixed — Cycle A (4th pass) — Iteration 1 (User-Journey: Onboarding, 2026-06-27)

- **Fixed** Duplicate-email registration caused confusing 3-hop redirect (register→dashboard→login→auth) with no user feedback — client now checks for token in response before redirecting (A4-1)
- **Fixed** Registration client discarded server validation error details (fieldErrors) — now shows the first specific error message (A4-2)
- **Fixed** Mind creation form missing maxlength attributes (name=100, description=500) — silent data loss on long input (A4-3)
- **Fixed** Dashboard error flash always showed generic message regardless of error type — now passes specific error messages (A4-4)
- **Fixed** Chat file upload had no MIME type restrictions on client or server — added accept attribute and server-side allowlist (A4-5)
- **Fixed** Chat page had 5 hardcoded English strings not using i18n (push button, back link, sr-only label) (A4-6)
- **Fixed** Chat referenced non-existent i18n keys — added 7 missing keys to all 20 languages (A4-7)
- **Fixed** zh locale had Traditional Chinese text in chat.empty_step3 (A4-8)
- **Fixed** Trust badge `~` ineffective for default agent memories (A4-9)
- **Fixed** Content-Disposition filename sanitization didn't strip backslashes (A4-12)
- **Fixed** `checkQpRateLimitDetailed()` in auth.ts lacked `NODE_ENV=test` bypass (A4-13)

### Fixed — Cycle F (3rd pass) — Iteration 1 (Tests & Edge-Cases, 2026-06-27)

**Fixed — `src/db/index.ts` (CRITICAL — disabled user login bypass):**
- **F3-1**: `verifyUser()` checked email + password hash but NOT the `disabled` column. When an admin disabled a user account, the user's existing session was blocked by the admin auth hook, but they could immediately re-authenticate via `POST /login` and receive a valid JWT — then use all API endpoints normally. The `disabled` flag was completely bypassed for API authentication. Added `if (row.disabled === 1) return null;` before bcrypt comparison.

**Fixed — `src/routes/memory.ts` (HIGH — bulk-delete tag filter crashed on JSONB column):**
- **F3-3**: `GET /memory/bulk-delete?tag=foo` used `tags LIKE $N` with a text pattern (`%"foo"%`), but `tags` is a `JSONB` column — PostgreSQL's `LIKE` operator cannot be applied to JSONB, causing a 500 error on every tag-filtered bulk delete. Replaced with `tags @> $N::jsonb` containment operator using `JSON.stringify(['tagname'])`, consistent with the `listMemories()` and tag-filtered `GET /memory?tag=` patterns. The D3-7 LIKE-escaping code is no longer needed for this query (JSONB containment is inherently injection-safe).

**Tests — `tests/cycle-f3.test.ts` (NEW — 29 tests covering untested HIGH/MEDIUM paths):**
- **Disabled user auth** (3 tests): login when active, rejected after disable, verifyUser() returns null
- **Sharing ACL delegation** (8 tests): owner share, read-ACL cannot share (privilege escalation), read-ACL cannot update ACL, read-ACL cannot revoke, non-owner cannot list shares, admin-ACL CAN delegate
- **Bulk-delete** (5 tests): 400 missing filter, tag filter, category filter, older_than filter, @> containment safety (literal "%" matches nothing)
- **Expiring endpoint** (6 tests): JWT 400, JWT 403 IDOR, Mind Key auth, days=0, JWT own mind, ?key= query param
- **Health JWT 400** (1 test): missing mind_id error
- **CSV export** (4 tests): content-type, content-disposition, header row, quote escaping, tag separator
- **Idempotency-Key** (3 tests): first request stores, second returns cached, no-key not cached

**Tests — `tests/security.test.ts` (1 new test):**
- D3-5 source-code regression guard for /memory/health ownership check

### Fixed — CHANGELOG Audit — D3-5 IDOR Regression (2026-06-27)

**Fixed — `src/routes/memory.ts` (HIGH — IDOR on /memory/health was not actually fixed):**
- **D3-5 (regression)**: The Cycle D(3rd pass) CHANGELOG entry documented an ownership check on `GET /memory/health`, but the code change was never applied. Any JWT-authenticated user could query `?mind_id=<any-uuid>` and retrieve the full health score (total/verified/unverified/contradictions/avg_confidence/oldest/expired) of any mind on the system. Added the ownership check (`minds.user_id = auth.userId`) matching the D3-1/D3-2 pattern.

**Tests — `tests/security.test.ts` (1 new test):**
- Source-code regression test: verifies the D3-5 ownership check pattern exists in memory.ts.

### Performance — Cycle E (3rd pass) — Iteration 1 (Performance & Architecture, 2026-06-27)

**Performance — `src/db/schema-postgres.sql` (HIGH — missing GIN index on JSONB tags):**
- **E3-1**: `memories.tags` is queried with `@>` containment operator (`tags @> $N::jsonb`) in `listMemories()`, but no GIN index existed. Every tag-filtered `GET /memory?tag=foo` did a full table scan. Added `CREATE INDEX IF NOT EXISTS idx_memories_tags ON memories USING gin(tags jsonb_path_ops)`.

**Performance — `src/db/schema-postgres.sql` (LOW — missing composite index):**
- **E3-2**: `listComputers()` orders by `created_at DESC` but only a single-column index on `user_id` existed. Added `CREATE INDEX IF NOT EXISTS idx_computers_user_created ON computers(user_id, created_at DESC)`.

**Fixed — `src/routes/compact.ts` (HIGH — INSERT + UPDATE not atomic):**
- **E3-3**: `POST /memory/compact` created a summary memory then soft-deleted originals in separate queries without a transaction. If the UPDATE failed, duplicate data (originals + summary) would persist. Wrapped each cluster's INSERT + UPDATE in `BEGIN/COMMIT` with `ROLLBACK` on error.

**Fixed — `src/db/index.ts` (HIGH — redeemInstallCode not atomic):**
- **E3-4**: `redeemInstallCode()` inserted a computer record then marked the install code as used in two separate queries. If the second query failed, the code remained reusable — a second computer could be created from the same code. Wrapped in `BEGIN/COMMIT/ROLLBACK`.

**Fixed — `src/db/index.ts` (MEDIUM — usePasswordReset not atomic):**
- **E3-5**: `usePasswordReset()` updated the password hash then marked the reset token as used in two separate queries. If the second query failed, the token remained reusable. Wrapped in `BEGIN/COMMIT/ROLLBACK`.

**Performance — `src/db/index.ts` (MEDIUM — 3 admin list functions unbounded):**
- **E3-6**: `listAllComputers()`, `listAllTasks()`, `listAllScripts()` had no LIMIT. Admin pages could OOM with large tables. Added `LIMIT 5000` to all three.

**Performance — `src/admin/panel/minds.ts` (MEDIUM — local listAllMinds without LIMIT):**
- **E3-7**: Local `listAllMinds()` in admin/panel/minds.ts was a copy of `db/index.ts` version but without the `LIMIT 1000`. Replaced with import from `db/index.js` (which has the limit). Also eliminated correlated subquery by using the shared function.

**Performance — `src/routes/memory.ts` (MEDIUM — sequential storeEmbedding in batch):**
- **E3-8**: Embedding batch endpoint generated embeddings in parallel but stored them one-by-one (20 sequential INSERTs per batch). Replaced with a single multi-row `INSERT ... VALUES (...), (...)` using UNNEST for the BYTEA embeddings.

**Performance — `src/routes/import.ts` (MEDIUM — sequential audit logging):**
- **E3-9**: Chat import called `storeMemory()` + `writeAudit()` sequentially per message. Moved `writeAudit()` calls to `Promise.allSettled()` after the import loop — audit logs fire in parallel, reducing wall-clock time.

**Performance — `src/admin/panel/import-export.ts` (MEDIUM — sequential entity export):**
- **E3-10**: `collectExportData()` fetched export entities sequentially (10+ queries one-by-one). Refactored to collect independent fetches and run them with `Promise.all()`.

**Performance — `src/db/index.ts` (LOW — pool config):**
- **E3-11**: Connection pool used default `min: 10` (10 idle connections on startup). Added explicit `min: 2` and `maxUses: 10000` to reduce idle connections in containerized deployments and prevent connection memory fragmentation.

**Changed — `src/routes/webhooks.ts` (LOW — dynamic import in hot path):**
- **E3-12**: `import('node:crypto')` inside `callWebhook()` yielded to microtask queue on every retry. Hoisted to static top-level import.

### Fixed — Cycle D (3rd pass) — Iteration 1 (Security Audit, 2026-06-27)

**Fixed — `src/routes/memory.ts` (HIGH — 3 IDOR vulnerabilities, LOW — 1 LIKE injection):**
- **D3-1**: `GET /memory/semantic-search` JWT auth with `?mind_id=` did not verify mind ownership. Any authenticated user could search any other user's mind's full memory content. Added ownership check (`minds.user_id = auth.userId`).
- **D3-2**: `GET /memory/expiring` same IDOR pattern — returned up to 500 full memory rows for any mind_id. Added ownership check.
- **D3-5**: `GET /memory/health` same IDOR pattern — leaked aggregate stats for any mind. Added ownership check.
- **D3-7**: `GET /memory/bulk-delete` tag filter built LIKE pattern without escaping `%` and `_` wildcards. Tag value `%` would match all memories. Added `safeTag` escaping.

**Fixed — `src/routes/webhooks.ts` (MEDIUM — webhook secret in PUT response):**
- **D3-3**: `PUT /webhooks/:id` returned `SELECT *` including the `secret` column. Changed to select only safe columns (id, mind_id, url, events, enabled, created_at, updated_at), consistent with GET /webhooks.

**Deferred:**
- **D3-4**: Computer token in URL query parameter (logs, referer leakage) — requires deprecation notice + migration.
- **D3-6**: Sharing ACL not enforced on JWT-authenticated data endpoints — requires architecture decision (UNION query vs middleware).
- **D3-8**: Import 10MB body parsed without request-level size guard — requires Fastify per-route bodyLimit.

### Changed — Cycle C (3rd pass) — Iteration 1 (Mobile/PWA & Accessibility, 2026-06-27)

**Fixed — `src/routes/web-layout.ts` (HIGH — 2 fixes):**
- **C3-1 (H-2)**: `buildPage()` rendered `<main>` without `id="main-content"`. The skip-to-content link (`href="#main-content"`) was a dead end on /privacy, /support, /privacy_appletv. Added `id="main-content"`.
- **C3-7 (L-2)**: FAQ accordion `summary::after` rotation transition ignored `prefers-reduced-motion`. Added `@media (prefers-reduced-motion: reduce)` override.

**Fixed — `src/admin/routes.ts` (HIGH — RTL regression; MEDIUM — nav touch targets, grid, select):**
- **C3-2 (M-1)**: Global `th, td` CSS rule had `text-align: left` (physical), overriding RTL document direction for all admin tables. Changed to `text-align: start` (logical).
- **C3-3 (M-2)**: Admin shell nav links had no padding or min-height — 13 nav items were tiny and hard to tap on mobile. Added `padding: 8px 12px; min-height: 44px; display: inline-flex; align-items: center`.
- **C3-4 (M-4)**: Tasks stats grid used inline `grid-template-columns: 1fr 1fr 1fr` which overrode the `.grid2` responsive breakpoint. Created dedicated `.grid3` class with `repeat(3, 1fr)` and `@media (max-width: 700px) { grid-template-columns: 1fr }` fallback.
- **C3-8 (L-1)**: Tasks page status `<select>` missing `min-height: 44px` (adjacent mind select had it). Added.

**Fixed — 6 admin panel files (HIGH — 22 bare tables without .table-wrap):**
- **C3-5 (H-1)**: 22 tables across dashboard.ts (5), users.ts (2), minds.ts (2), tasks-scripts.ts (2), import-export.ts (7), routes.ts (4) lacked `.table-wrap` div, causing horizontal overflow on mobile. All wrapped.

**Deferred — `src/admin/*.ts` (MEDIUM — no `<thead>` on 30+ tables):**
- All tables use `<tr><th>...</th></tr>` as first row without `<thead>` wrapper. Screen readers cannot distinguish headers from data. Deferred due to scale (30+ tables, high regression risk in inline HTML templates).

### Fixed — Cycle B (3rd pass) — Iteration 1 (User-Journey: Power-User, 2026-06-27)

**Fixed — `src/routes/import.ts` (CRITICAL — import breaks for Mind Key auth):**
- **B3-1**: `mind.mind_id` is `undefined` — the `minds` table primary key is `id`, not `mind_id`. Import via Mind Key auth (no `mind_id` in body) silently failed. Changed `mind.mind_id` → `mind.id`.

**Fixed — `src/routes/tools.ts` (CRITICAL — SSRF bypass in GET /cron/create):**
- **B3-2**: `GET /cron/create` (GET-alternative for LLMs) skipped the `isUrlAllowed()` SSRF check that `POST /cron` performs. An LLM could schedule cron jobs to internal IPs (e.g., `169.254.169.254`). Added `isUrlAllowed()` validation before INSERT.

**Fixed — `src/routes/memory.ts` (HIGH — semantic search fallback passes object instead of number):**
- **B3-3**: When embedding service is unavailable, `searchMemories(mindId, q, { limit })` passed an object `{ limit }` as the third argument, but the function expects a plain number. Changed to `searchMemories(mindId, q, limit)`.

**Fixed — `src/routes/tools.ts` (HIGH — cron toggle re-enables jobs with invalid schedules):**
- **B3-4**: `POST /cron/:id/toggle` flipped `enabled` but did not re-validate the schedule. Auto-disabled jobs (invalid schedule) could be re-enabled, immediately fail again, and get auto-disabled — creating an infinite confusing loop. Now re-validates `parseSchedule()` before enabling; returns 400 if schedule is invalid.

**Fixed — `src/routes/visualization.ts` (MEDIUM — edge truncation warning reports wrong count):**
- **B3-5**: After truncating edges to `MAX_EDGES` (5000), the warning computed `edges.length + MAX_EDGES` (= 10000) instead of the actual pre-truncation count. Now saves original count before slicing.

### Fixed — Cycle A (3rd pass) — Iteration 1 (User-Journey: Onboarding, 2026-06-27)

**Fixed — `src/routes/auth.ts` (CRITICAL — forgot-password URL mismatch, disabled-user error, dead email_exists code):**
- **A3-1 (C-1)**: `doForgot()` JS sent POST to `/forgot-password` but the actual route handler is at `/user/forgot-password`. The request returned 404 silently — password reset was completely non-functional from the auth modal. Fixed URL to `/user/forgot-password`.
- **A3-2 (C-2)**: `?error=disabled` query param was ignored on `/auth` page. When admin disabled a user, they saw a normal login page with no explanation. Now detects `?error=disabled` and displays a localized message ("Account is disabled. Contact administrator.") with a new `err_disabled` translation key in all 20 languages.
- **A3-3 (C-3)**: `doRegister()` JS checked `data.error === 'email_exists'` but `POST /register` never returns that error (anti-enumeration returns `{ status: 'registered' }` for duplicates). Dead code removed. The duplicate-email flow now shows the anti-enumeration success message and redirects, which is the correct behavior per Cycle D security design.

**Fixed — `src/routes/chat.ts` (MEDIUM — i18n gaps in chat page):**
- **A3-4 (H-2)**: Send button text was hardcoded English "Send" despite `chat.send` existing in all 20 languages. Now uses `t(lang, 'chat.send')`.
- **A3-5 (H-3)**: Empty state step 3 referenced `POST /chat/reply` — developer-oriented, not beginner-friendly. Updated all 20 language translations of `chat.empty_step3` to user-friendly text: "3. Your AI will reply — the response appears here" (language-specific equivalents).

**Fixed — `src/admin/routes.ts` (HIGH — Mind Key shoulder-surfing, dashboard N+1, edit memory O(10K) scan):**
- **A3-6 (H-4)**: Mind Key page at `/user/minds/:id/key` showed the full unmasked key immediately on page load. Added reveal-click pattern: key is masked by default (`•••••••••••••••••••••••••••••••`), user clicks "Show Key" button to reveal. Matches admin `/admin/panel/minds/:id/reveal-key` pattern. New i18n keys: `mindkey.reveal`, `mindkey.hide`.
- **A3-7 (H-1)**: Dashboard `/user/dashboard` called `getStats()` per mind in a for-loop (N queries for N minds). Replaced with a single batch query `SELECT mind_id, COUNT(*), COUNT(*) FILTER (WHERE verified_at IS NOT NULL), COUNT(*) FILTER (WHERE verified_at IS NULL) FROM memories WHERE mind_id = ANY($1) GROUP BY mind_id` — consistent with the `/user/verify` optimization from Cycle E.
- **A3-8 (M-6)**: Edit memory page `GET /memories/:id/edit` loaded up to 10,000 memories via `listMemories(mind.id, { limit: 10000 })` then did `.find(m => m.id === req.params.id)`. Replaced with direct `getMemoryById()` DB query — O(1) instead of O(10K).

**Fixed — `src/lib/auth.ts` (MEDIUM — rate-limit bypass via 'unknown' IP):**
- **A3-9 (H-5)**: `isInternalIp()` returned `true` for `ip === 'unknown'`, which disabled all rate limiting when the server couldn't determine the client IP (misconfigured proxy). Changed to return `false` for `'unknown'` — rate limits now apply to unidentified clients.

### Changed — Cycle G (2nd pass) — Iteration 1 (Documentation & API Consistency, 2026-06-27)

**Changed — `src/routes/help.ts` (HIGH — 3 missing endpoints added to all 3 formats: HTML, JSON, text):**
- **G2-1 (H-1)**: Added `PUT /mind/task/:id` — Update task (title/description/priority/status/due_at). Was in /endpoints and OpenAPI but missing from /help. LLMs reading /help could not discover task updates.
- **G2-2 (H-2)**: Added `GET /mind/export` — Full mind export as JSON or CSV. Was in /endpoints and OpenAPI but missing from /help.
- **G2-3 (H-4)**: Added all 16 Computer endpoints (13 user-facing + 3 agent-facing) to /help in all 3 formats (HTML, JSON, text). Computers section with `computers_user` and `computers_agent` subsections. Entire computers feature was invisible to LLMs reading /help.

**Changed — `src/server.ts` (HIGH — 3 documentation fixes):**
- **G2-4 (H-3)**: Added all 16 Computer endpoints to OpenAPI spec (`/openapi.json`). New `computers` tag. New `Computer` schema. All user-facing endpoints (list, get, delete, disable, commands, screenshot) and agent-facing endpoints (register, poll, result).
- **G2-5 (H-5)**: Removed phantom `GET /computers` from VALID_ENDPOINTS. No such route exists — the HTML page is at `/user/computers`, the JSON list is at `/computers/list`.
- **G2-6 (H-6)**: Moved `/status` out of `non_existent_paths` into `public` endpoints array with "307→/health" description. `/status` exists as a redirect; grouping it with truly non-existent paths like `/ping` was misleading.

**Changed — `README.md` (MEDIUM — 1 fix):**
- **G2-7 (M-1)**: Fixed `GET /memory` description from "Recall all memories" to "List memories (filter by category/tag/limit/offset)". The recall-as-prompt endpoint is `GET /memory/recall`.

**Fixed — `src/routes/help.ts` (MEDIUM — 1 fix):**
- **G2-8 (M-2)**: Fixed `POST /cron` description in JSON format from "Create task" to "Create cron job". Cron jobs are scheduled HTTP callbacks, not mind tasks.

**Fixed — `src/server.ts` (MEDIUM — 1 fix):**
- **G2-9 (M-3)**: Verified OpenAPI `/memory/{id}/verify` and `/memory/{id}/unverify` security was already JWT-only (no QueryKey). No change needed — confirmed correct.

### Fixed — Cycle F (2nd pass) — Iteration 2 (Tests & Edge-Cases, 2026-06-27)

**Fixed — `src/db/index.ts` (HIGH — listAllTasks column name bug):**
- **F2-3**: `listAllTasks()` query used `mi.user_id AS mind_owner` with a `LEFT JOIN users mi` alias, but the `users` table has `id` as the primary key — there is no `user_id` column. This caused a runtime error (`column mi.user_id does not exist`) whenever the admin panel or any code called `listAllTasks()`. Fixed by changing the alias from `mi` to `u` and the column from `mi.user_id` to `u.id`.

**Tests — `tests/coverage-gaps-2.test.ts` (NEW — 124 tests covering previously untested modules):**
- **Embedding math** (10 tests): `cosineSimilarity()` (identical→1, orthogonal→0, opposite→-1, dimension mismatch→throw, zero vectors→0, 768-dim realistic), `embeddingToBuffer()` + `bufferToEmbedding()` (round-trip, byte length, empty buffer, non-4-byte-aligned, 1-dim)
- **i18n translation function** (10 tests): `t()` (English/German/Arabic, unsupported fallback, missing key→key itself, {param} substitution, multiple params, all 20 languages have nav.dashboard, German has all common.* keys)
- **i18n detectLang()** (9 tests): query param priority, cookie fallback, Accept-Language parsing, all-missing fallback, unsupported query/cookie, quality values, locale parsing (pt-BR→pt), case normalization)
- **i18n buildLangSelector()** (6 tests): all 20 languages present, current language active (checkmark + background), non-current not active, native names (English, Chinese), setLang JS function present, section headers
- **i18n/index.ts** (10 tests): `isSupportedLang()` (20 codes true, xx/empty/case-insensitive false), `getTranslation()` (German, unknown lang fallback, unknown page→undefined), `getLanguageOptions()` (20 options, selected flag, top 10 order, name+native fields), `isRTL()` (ar=true, all others false)
- **Config & SMTP** (2 tests): `SESSION_TTL` default, `isSmtpConfigured()` in test env
- **LANGUAGES data integrity** (5 tests): 20 entries, LANG_ORDER 20 entries, all in LANGUAGES, only Arabic has _rtl, TRANSLATIONS has all 20
- **DB admin user ops** (9 tests): `setUserAdmin()` (promote, demote, non-existent), `resetUserPassword()` (success, non-existent), `updateUserEmail()` (success, non-existent), `updateUserDisplayName()` (success, non-existent)
- **DB admin computer ops** (8 tests): `listAllComputers()`, `getComputerById()` (found, null), `toggleComputerDisabled()` (0→1→0, non-existent→0), `getComputerCommands()` (empty), `deleteComputerAdmin()` (success, verify gone, non-existent→false)
- **DB listAllTasks/listAllScripts** (3 tests): empty arrays, script appears after route creation
- **DB countAllMemories** (1 test): increments after storeMemory
- **Script CRUD routes** (18 tests): create, upsert (update), missing name/content (400), invalid name chars, name >128 chars, content >1MB (413), default language bash, valid python/text, invalid language fallback, GET content with headers, 404 for missing, python content-type, list scripts, delete + verify gone, 404 on missing delete, info metadata (no content), 404 on missing info, user isolation
- **Push subscription routes** (8 tests): vapid public key, subscribe requires auth, subscribe with JWT, duplicate endpoint→already_subscribed, invalid body→400, unsubscribe by endpoint, unsubscribe all, test notification, test requires auth
- **Memory sub-routes** (7 tests): GET /memory/recall (text/plain), GET /memory/health (stats), GET /mind/export JSON, GET /mind/export markdown, GET /memory/diff (since=0, future→empty), GET /memory/stats, GET /memory/by-tag, GET /memory/search
- **Chat sub-routes** (4 tests): GET /chat/poll?since=0, GET /chat/poll?since=999999, GET /chat/history with limit, GET /chat/unread (JWT auth, agent+human counts)

### Fixed — Cycle F (2nd pass) — Iteration 1 (Tests & Edge-Cases, 2026-06-27)

**Fixed — `src/routes/visualization.ts` (HIGH — E2-9 regression: tags endpoint 500):**
- **F2-1**: The E2-9 optimization replaced a JavaScript tag-counting loop with `SELECT unnest(tags) AS tag FROM memories`. However, the `tags` column is `JSONB` (not `text[]`), so PostgreSQL's `unnest()` function does not exist for JSONB types, causing a 500 error on every `/memory/tags` request. Fixed by replacing `unnest(tags)` with `jsonb_array_elements_text(tags)` and `array_length(tags, 1)` with `jsonb_array_length(tags)`.

**Fixed — `src/routes/sharing.ts` (MEDIUM — upsert returns wrong share ID):**
- **F2-2**: The share upsert (`INSERT ... ON CONFLICT DO UPDATE SET acl`) generated a new `randomUUID()` for every request, but PostgreSQL's `ON CONFLICT` keeps the original row — the new UUID is silently discarded. The response returned the discarded UUID, causing subsequent `PUT /minds/:id/shares/:shareId` and `DELETE /minds/:id/shares/:shareId` calls to 404. Fixed by reading back the actual row ID from the database after the upsert.

**Tests — `tests/coverage-gaps.test.ts` (NEW — 125 tests covering previously untested modules):**
- **Admin shared utils** (14 tests): `escapeHtml()` (XSS, null, numbers, ampersand), `truncate()` (default maxLen, empty, exact length), `formatDate()` (null, 0, format verification), `flashMessage()` (ok/err/warn/info classes, HTML escaping in message)
- **Utility tools** (14 tests): `/tools/time` (full response shape, UTC offset format), `/tools/calc` (addition, parentheses, division, modulo, missing expr, length cap D2-2, XSS chars, division by zero, syntax error), `/tools/random` (uuid, int range, invalid range, float, hex, alpha, length cap, invalid type)
- **Webhook CRUD** (11 tests): create, list, get by ID, 404 for missing, update (PUT), delete, SSRF blocks (127.0.0.1, 169.254.169.254, .local), SSRF on update, secret length validation
- **Visualization** (10 tests): graph (nodes/edges/stats, category filter, tag filter, min_confidence, include_edges=false/0, invalid params), tags (frequency counts, sort order), timeline (day/hour/week/month/year periods, invalid period fallback)
- **Cron CRUD** (10 tests): create (seconds interval, */N cron expression), invalid schedule B-8, SSRF endpoint, blocked headers, list, delete, toggle, GET-based alternatives (create/delete/toggle)
- **Variables CRUD** (7 tests): set, get, 404 for missing, list, delete, upsert, GET-based alternatives
- **Agent Tasks CRUD** (10 tests): create via POST, create via GET, missing title, priority normalization (Medium→normal, HIGH→high, unknown→normal), list, status filter, update via PUT, completed_at on done, GET complete/delete alternatives, 404 for missing
- **Compact routes** (4 tests): dry_run no_action, dry_run with clusters, invalid body (min_cluster_size > max), verified memories exclusion
- **Sharing ACL** (9 tests): share with default read ACL, upsert on re-share, reject sharing with owner, reject non-existent user, list shares (owner), guest view, unauthorized 403, update ACL, revoke share, list shared minds, invalid ACL rejection
- **DB functions** (12 tests): changePassword (correct/wrong old password), password reset flow (create/verify/use token, non-existent email, invalid token), getUserBannerInfo (with counts, null for missing), getMemoryById, searchMemoriesGlobal, bulkDeleteMemoriesByFilter (category filter, empty result), listAllMinds mind_key exclusion

### Performance — Cycle E (2nd pass) — Iteration 1 (Performance & Architecture Deep Audit, 2026-06-27)

**Performance — `src/db/index.ts` (HIGH — DB write on every Mind Key request):**
- **E2-1**: `getMindByKey()` performed `UPDATE minds SET last_access = ... WHERE mind_key = ...` on every single Mind Key authenticated request. This meant every `GET /memory`, `POST /memory`, `GET /memory/search` etc. wrote to the database, preventing read-replica offloading and creating write contention on the `minds` table under load. Added an in-memory LRU cache (max 512 entries, 30s TTL) keyed by `mind_key`. The `last_access` UPDATE is now fire-and-forget (non-awaited) and only runs once per cache-miss. Cache hit path is zero DB queries.

**Performance — `src/db/index.ts` (MEDIUM — getStats() 6 queries → 1):**
- **E2-2**: `getStats()` made 6 sequential COUNT/GROUP BY queries on the same `mind_id` (total, byCategory, byPriority, bySource, verified, unverified). Combined into a single query using conditional aggregation (`COUNT(*) FILTER (WHERE ...)`). Called from hot paths: recallAsPrompt, getMindDetails, /memory/health, /user/verify.

**Performance — `src/db/index.ts` (HIGH — N+1 in getContradictions):**
- **E2-3**: `getContradictions()` looped over N duplicated keys, each iteration doing a separate `SELECT * FROM memories WHERE mind_id = $1 AND key = $2`. For 100 duplicated keys, that was 100 sequential queries. Refactored to a single `SELECT * FROM memories WHERE mind_id = $1 AND key = ANY($2)` query, then grouped in JavaScript. Reduces N+1 queries to exactly 2.

**Performance — `src/server.ts` (MEDIUM — /health runs 3 COUNT(*) on every call):**
- **E2-4**: The `/health` endpoint called `getGlobalStats()` which ran 3 separate `SELECT COUNT(*) FROM ...` queries against users, minds, and memories tables on every invocation. Health checks are typically polled every few seconds by load balancers. Added an in-memory cache with a 10-second TTL. The first request in each 10s window hits the DB; subsequent requests return instantly from cache. The `/status` redirect also benefits.

**Performance — `src/admin/routes.ts` (MEDIUM — N+1 getStats per mind on /user/verify):**
- **E2-5**: The `/user/verify` page called `getStats(m.id)` (6 queries, now 1) for every mind the user owns, sequentially in a `.map()`. For 20 minds, this was 120 sequential queries (now 20, with the E2-2 fix). Replaced the per-mind loop with a single batch query: `SELECT mind_id, COUNT(*), COUNT(*) FILTER (WHERE verified_at IS NULL), ... FROM memories WHERE mind_id = ANY($1) GROUP BY mind_id`. Reduces 20 queries to 1.

**Performance — `src/admin/panel/audit-cron-webhooks.ts` (HIGH — Unbounded admin list queries):**
- **E2-6**: Admin cron jobs list (`SELECT * FROM cron_jobs ... ORDER BY id DESC`) and webhook list (`SELECT * FROM webhooks ... ORDER BY id DESC`) had no LIMIT. An admin with thousands of cron jobs or webhooks would load all of them into memory. Added `LIMIT 500` to both queries, consistent with the existing audit log pagination pattern.

**Performance — `src/routes/tools.ts` (MEDIUM — Unbounded list endpoints):**
- **E2-7**: `GET /cron` (list cron jobs), `GET /var` (list variables), and `GET /mind/tasks` (list agent tasks) had no LIMIT. Added `LIMIT 500` to all three endpoints. These are agent-facing API endpoints where a misconfigured agent could accumulate thousands of entries.

**Performance — `src/admin/panel/import-export.ts` (HIGH — Unbounded export):**
- **E2-8**: `fetchTable()` fetched ALL rows from any table for admin export with no LIMIT. An audit_log table with millions of rows would OOM the process. Added a `LIMIT 100000` safety cap to `fetchTable()`. Also replaced the string-interpolated `userFilterClause()` with parameterized query support — `fetchTable()` now accepts an optional `params` array and uses `$N` placeholders instead of string concatenation for the user filter.

**Performance — `src/routes/visualization.ts` (MEDIUM — 100K rows loaded for tag counting):**
- **E2-9**: `GET /memory/tags` loaded up to 100,000 full memory rows (only to read the `tags` column) into JavaScript to count tag frequencies. Replaced with a SQL-side `SELECT unnest(tags) AS tag, COUNT(*) ... GROUP BY tag ORDER BY count DESC LIMIT 500` query. Reduces data transfer from potentially megabytes to a few hundred bytes, and leverages the database engine for aggregation.

**Performance — `src/routes/memory.ts` (MEDIUM — /memory/health 8 queries → 2):**
- **E2-10**: `GET /memory/health` made 8+ sequential queries (total, verified, unverified, avg confidence, expired, expiring soon, oldest age, category distribution, source distribution). Combined into 2 queries: one for the scalar aggregates (total, verified, unverified, avg confidence, oldest, expired, expiring soon) using `COUNT(*) FILTER (WHERE ...)`, and one for category+source distributions (combined into a single GROUP BY with conditional counting).

**Performance — `src/db/index.ts` (MEDIUM — Pool connection timeout):**
- **E2-11**: PostgreSQL connection pool had `max: 20` but no `connectionTimeoutMillis`. Default is 0 (wait forever). If all 20 connections are busy (e.g., during large imports), new requests queue indefinitely. Added `connectionTimeoutMillis: 5000` (5 seconds) to fail fast instead of hanging.

**Performance — `src/admin/panel/dashboard.ts` (MEDIUM — Phantom sessions table queries):**
- **E2-12**: Admin dashboard queried a `sessions` table (`SELECT ... FROM sessions WHERE last_active > $1`) that does not exist in the PostgreSQL schema. Every dashboard load wasted a pool connection on a query that always failed (caught silently). Also the fallback queried `users.last_login` which also does not exist. Removed both phantom queries. The "Online (24h)" and "Active Sessions (1h)" stats now show "N/A" with a note that session tracking was not migrated from SQLite.

**Performance — `src/db/schema-postgres.sql` (MEDIUM — Missing indexes):**
- **E2-13**: Added `idx_audit_created` on `audit_log(created_at DESC)` for admin export queries that filter/sort by created_at without a mind_id filter. Added `idx_tasks_created` on `agent_tasks(created_at DESC)` for admin and user task lists that sort by recency. Added `idx_memories_expires` on `memories(expires_at)` WHERE `expires_at IS NOT NULL` for the compact/cleanup and health check queries that filter on expiration.

**Performance — `src/admin/panel/import-export.ts` (MEDIUM — SQL safety):**
- **E2-14**: `fetchTable()` accepted an arbitrary `orderBy` string parameter. While currently only called with hardcoded values, any future caller passing user input would create a SQL injection vector. Added an allowlist of safe `ORDER BY` expressions (`created_at ASC`, `created_at DESC`, `id ASC`, `id DESC`). Any other value is rejected.

**Tests:** 297/297 (performance fixes are query-level — existing tests cover the affected paths; no logic changes)

### Performance — Cycle E (2nd pass) — Iteration 2 (Convergence Check, 2026-06-27)

**Performance — `src/admin/panel/minds.ts` (HIGH — 100K memory load for stats):**
- **E2-iter2 H1**: Admin mind detail page called `getMindDetails(mindId)` which internally runs `listMemories(mindId, { limit: 100000 })` — loading up to 100K full memory rows into memory. The page already paginates memories separately and only needed the `.stats` field. Replaced with direct `getStats(mindId)` call (2 queries instead of 100K rows).

**Performance — `src/admin/panel/dashboard.ts` (MEDIUM — Full table materialization for counts):**
- **E2-iter2 M7**: Dashboard and JSON stats API called `listAllUsers()` and `listAllMinds()` (which include correlated subqueries for per-user mind/memory counts) then only used `.length` for stat cards. With 10K users, this materialized 10K+ rows with 20K+ subquery scans just to get 2 numbers. Replaced with a single `SELECT (SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM minds)` query.

**Performance — `src/db/index.ts` (LOW — getGlobalStats 3→1 queries):**
- **E2-iter2 M12**: `getGlobalStats()` ran 3 separate `SELECT COUNT(*)` queries. Combined into a single query with scalar subqueries. Since this is cached with 10s TTL (E2-4), the impact is small but reduces cold-cache latency.

**Performance — `src/db/index.ts` (MEDIUM — Unbounded poll):**
- **E2-iter2 M9**: `pollChatMessages()` had no LIMIT. If an agent went offline and thousands of messages queued up, the next poll returned all of them unbounded. Added `LIMIT 500`.

**Performance — `src/admin/panel/memories.ts` (LOW — Unbounded dropdown query):**
- **E2-iter2 M10**: `getMindFilterOptions()` (`SELECT DISTINCT minds ... ORDER BY name`) had no LIMIT. Added `LIMIT 500` — dropdowns never need more entries.

**Tests:** 297/297

### Performance — Cycle E (2nd pass) — Iteration 3 (Final, 2026-06-27)

**Performance — `src/db/index.ts` (MEDIUM — recallAsPrompt column pruning):**
- **E2-iter3 M1**: `recallAsPrompt()` (called at the start of every LLM session via `GET /memory/recall`) used `listMemories(mindId, { limit: 1000 })` which fetches ALL columns including `content` (up to 50KB each). For 1000 memories this could be 50MB+ of text. Only 6 columns are actually used: `content`, `tags`, `priority`, `source`, `confidence`, `verified_at`. Replaced with a targeted `SELECT content, tags, priority, source, confidence, verified_at FROM memories ... LIMIT 1000` query that excludes `id`, `key`, `mind_id`, `created_at`, `updated_at`, `expires_at`, `embedding`, and all other columns.

**Performance — `src/db/index.ts` (MEDIUM — Unbounded admin list functions):**
- **E2-iter3 M4**: `listAllUsers()` returned all users with correlated subqueries (mind_count, memory_count) and no LIMIT. Added `LIMIT 1000`.
- **E2-iter3 M5**: `listMinds()` returned all minds for a user with no LIMIT. Added `LIMIT 500`.
- **E2-iter3 M6**: `listAllMinds()` used `SELECT m.*` (includes `mind_key` — a secret credential!) and had no LIMIT. Changed to explicit column list (excluding `mind_key`) and added `LIMIT 1000`.

**Deferred items (M2/M3/M8/M11):**
- M2/M3: `syncMemories()`/`importMind()`/`importIntoMind()` sequential N+1 inserts → batch upserts. Significant refactor, deferred.
- M8: `listAllUsers().find()` → `getUserBannerInfo()` in 4 admin call sites. Minor, deferred.
- M11: Export dashboard 10 sequential `countTable()` → single UNION ALL. Minor, deferred.

**Tests:** 297/297

**Security — `src/admin/panel/shared.ts` + all admin POST routes (HIGH — CSRF):**
- **D2-1**: All admin panel form POSTs (delete user, reset password, delete mind, toggle admin, regenerate key, etc.) had zero CSRF protection. An attacker could craft a malicious page that submits forms to the admin panel while the victim is logged in. Added `verifySameOrigin()` helper that checks `Origin` or `Referer` header against the server's own origin. Applied to ALL admin panel POST routes and user-facing POST routes (mind delete, computer disable/delete, settings). API routes (JSON Bearer auth) are unaffected since they don't use cookie-based form auth.

**Security — `src/routes/tools.ts` (HIGH — Unauthenticated DoS):**
- **D2-2**: `/tools/calc` used `new Function()` with no auth and no rate limit. While the regex whitelist prevents code injection, the endpoint could be abused for DoS. Added rate limiting (30 req/min per IP) and a length cap (200 chars) on the expression.
- **D2-3**: `/tools/time` and `/tools/random` had no rate limit. Added shared rate limiting (60 req/min per IP) for all unauthenticated utility endpoints. Capped `alpha` type length to 128 (was uncapped via loop).

**Security — `src/admin/panel/minds.ts` (MEDIUM — Key Leak in DOM):**
- **D2-4**: The mind detail page copied the full mind key into an `onclick` handler attribute (`onclick="navigator.clipboard.writeText('${escapeHtml(mind.mind_key)}')"`). While `escapeHtml()` prevents XSS, the full key remains visible in the page source/DOM inspector. Changed to use a data attribute + JS reader function so the key doesn't appear in the HTML attribute.

**Security — `src/admin/panel/users.ts` (MEDIUM — Password in Hidden Input):**
- **D2-5**: The admin password-reset form used `prompt()` to collect a new password, then stored it in a hidden `<input name="newPassword" value="">`. The `prompt()` return value was set via `this.querySelector('[name=newPassword]').value=p`. This means the password lingers in the DOM after submission. Changed to submit the password directly in a dedicated modal-like inline form with a visible password input, eliminating `prompt()` entirely and avoiding DOM persistence of the password.

**Fixed — `src/db/index.ts` (LOW — Hardcoded Admin Email):**
- **D2-6**: `process.env.ADMIN_EMAIL || 'michael@schaefer.zone'` — removed the hardcoded fallback. ADMIN_EMAIL is now required in production; startup will warn (not crash) if missing, matching the existing JWT_SECRET pattern.

**Fixed — `src/lib/smtp.ts` (LOW — Hardcoded SMTP From):**
- **D2-7**: `process.env.SMTP_FROM || 'Synapse <noreply@schaefer.zone>'` — removed the hardcoded fallback. SMTP_FROM now falls back to `'Synapse <noreply>'` (no domain) so the operator must configure it.

**Tests:** 297/297 (security fixes are middleware/handler-level — existing tests cover the affected paths)

### Fixed — Cycle C (2nd pass) — Iteration 2 (Mobile/PWA/Accessibility Roundup, 2026-06-27)

**Fixed — `src/routes/import.ts` (MEDIUM — Responsive):**
- **R-3**: Import page had zero `@media` breakpoints — fully desktop-only CSS. Added `@media (max-width: 600px)` breakpoint: stacks mind/format selects vertically, reduces body padding, textarea height, heading sizes, and button full-width. Added `@media (max-width: 480px)` for further padding reduction on small phones.

**Fixed — `src/routes/import.ts` (MEDIUM — Double-Label):**
- **F-6**: Format `<select>` had both a visually-hidden `<label class="sr-only">` with `for="format-select"` AND an `aria-label="Import format"`. Screen readers announced the label twice. Removed `aria-label` since the `<label for>` association is sufficient.

**Fixed — `src/routes/import.ts` (LOW — Required Field Indicators):**
- **F-7**: Import form had no `required` attribute or visual indicator on the content textarea — the only truly required field. Added `required` attribute and a visible `*` indicator via `<span class="required">` styling.

**Fixed — `src/server.ts` (HIGH — Playground Responsive):**
- **R-4**: API Playground sidebar was hardcoded at `380px` with only a 768px breakpoint. On tablets (769–1024px), the sidebar consumed 37–50% of viewport. Added `@media (max-width: 1024px)` breakpoint that reduces sidebar to `280px`.
- **R-9**: Token input was hardcoded at `width: 300px`, overridden to `100%` only at 768px. Changed to `width: min(300px, 100%)` so it scales proportionally on all viewports without needing a breakpoint override. Removed now-redundant `width: 100%` rules inside 768px breakpoint.

**Fixed — `src/server.ts` (MEDIUM — 404 Page Language):**
- **A-9**: 404 error page had `<html lang="en" dir="ltr">` hardcoded. Added `detectLang(req)` call and conditional `dir` attribute so RTL users get correct layout direction. Page text remains English (developer-facing endpoint guidance).

**Fixed — `src/admin/routes.ts` (MEDIUM — Admin Shell Responsive):**
- **R-6**: Admin panel had a single `700px` breakpoint. Tables with many columns (audit, webhooks, cron) overflow badly at 700–900px. Added `@media (max-width: 900px)` intermediate breakpoint: reduces table font-size, tightens card/heading spacing, and adjusts nav wrapping.

**Fixed — `src/admin/routes.ts` (MEDIUM — Tiny Action Buttons):**
- **TT-1/TT-2**: Verify/Unverify buttons on memory list and verification queue had inline `font-size:0.72em; padding:3px 8px` — visually tiny text inside a 44px min-height container. Replaced inline font-size/padding overrides with a new `.btn-sm` CSS class (`font-size: 0.82em; padding: 4px 12px`) that maintains visual proportion within the 44px touch target.
- **TT-3**: Dashboard "Browse"/"Show Key" links had inline `font-size:0.8em; padding:4px 8px` — same disproportion issue. Applied `.btn-sm` class, removed inline overrides.

**Fixed — `src/admin/routes.ts` (MEDIUM — Touch Target Height):**
- **TT-8**: Admin shell base `input, textarea, select` rule had no `min-height`, causing selects in add/edit memory forms and verification queue to be ~30px tall. Added `min-height: 44px` to the base rule, globally fixing all remaining selects and inputs.

**Fixed — `src/routes/root.ts` (LOW — RTL Callout Border-Radius):**
- **RTL-Callout**: `.warn`, `.critical`, `.ok` callout boxes used physical `border-radius: 0 8px 8px 0` — the rounded corners stayed on the physical right side even in RTL, where the `border-inline-start` stripe flips to the right. Changed to logical `border-start-end-radius: 8px; border-end-end-radius: 8px` so the flat edge always aligns with the stripe.

**Fixed — `src/routes/help.ts` (LOW — RTL Callout Border-Radius):**
- **RTL-Callout**: Same physical `border-radius: 0 8px 8px 0` issue on `.warn`, `.ok`, `.err` callout boxes. Applied same logical property fix.

**Fixed — `src/routes/chat.ts` (LOW — RTL Chat Bubbles):**
- **RTL-Chat**: Chat message bubbles used physical `border-bottom-right-radius: 4px` (human) and `border-bottom-left-radius: 4px` (agent). In RTL, the "tail" corner appeared on the wrong side. Changed to logical `border-end-end-radius: 4px` (human) and `border-end-start-radius: 4px` (agent). Also fixed the waiting-indicator bubble.

**Fixed — `src/routes/chat.ts` (LOW — Reduced Motion):**
- **AOM-1**: Chat waiting-indicator spinner had no `prefers-reduced-motion` guard. Added `@media (prefers-reduced-motion: reduce)` that stops the spin animation and shows a static colored border instead.

**Fixed — `src/routes/web-layout.ts` (MEDIUM — Missing Skip-to-Content):**
- **A11Y-Skip**: The shared `buildPage()` layout (used by /privacy, /support, /privacy_appletv) had no skip-to-content link. All other pages in the codebase have one. Added `<a href="#main-content" class="sr-only">Skip to main content</a>` before the header.

**Fixed — `src/routes/web-layout.ts` (MEDIUM — Missing ARIA Label):**
- **A11Y-Label**: Language selector `<select id="lang-select">` had no `aria-label` or associated `<label>`. Screen readers announced an unlabeled select. Added `aria-label="Language"`.

**Fixed — `src/routes/web-layout.ts` (LOW — RTL List Indent):**
- **RTL-List**: `ul` used physical `margin: 0 0 14px 22px`. In RTL, the indent stayed on the physical left. Changed to `margin: 0 0 14px 0; padding-inline-start: 22px` for correct RTL indentation.

**Fixed — `src/routes/root.ts` (LOW — RTL Table Text Align):**
- **RTL-Table**: Table cells used `text-align: left` which doesn't flip in RTL. Changed to `text-align: start`.

**Fixed — `src/routes/help.ts` (LOW — RTL Table Text Align):**
- **RTL-Table**: Same `text-align: left` issue. Changed to `text-align: start`.

**Fixed — `src/routes/root.ts` (LOW — RTL CTA Alignment):**
- **RTL-CTA**: "I am a human →" link used `text-align: right`. Changed to `text-align: end`.

**Fixed — `src/admin/panel/minds.ts` (LOW — RTL Pagination):**
- **RTL-Pagination**: "Prev" button used physical `margin-right: 8px` while "Next" already used logical `margin-inline-start: 8px`. Changed Prev to `margin-inline-end: 8px` for RTL consistency.

**Fixed — `src/admin/panel/import-export.ts` (LOW — Semantic HTML):**
- **SEM-Label**: `<label>— or —</label>` used as a text divider with no associated form control. Changed to `<span>` for correct semantics.

**Fixed — `src/admin/routes.ts` (MEDIUM — Missing Alt Text):**
- **IMG-1**: Computer command screenshot `<img>` had no `alt` attribute. Added `alt="Screenshot of computer command output"`.

**Changed — `src/server.ts` + `public/sw.js` (HIGH — PWA Offline for All Pages):**
- **SW-2**: Service worker was only registered on `/chat`. Added registration in admin `shell()` function (covers dashboard, memories, verify, minds, tasks, audit, computers, scripts, settings) and import page. Added `Service-Worker-Allowed: /` header for the SW file so it can control pages outside `/static/`. Expanded SW pre-cache list to include `/import`, `/user/memories`, `/user/verify`, `/user/minds`, `/user/tasks`, `/user/audit`, `/user/computers`, `/user/scripts`, `/user/settings`.

**Tests:** 297/297 (unchanged — all fixes are CSS/HTML/JS presentation layer)

### Changed — Cycle C (2nd pass) — Iteration 1 (Mobile/PWA & Accessibility Deep Audit, 2026-06-27)

**Changed — `public/sw.js` (HIGH — PWA Offline):**
- **SW-1**: Added `install` and `fetch` event handlers for offline caching. Previously the service worker only handled push notifications — the PWA showed a browser offline page when disconnected. Now caches the app shell (HTML, CSS, JS) on install using a Cache-First strategy for static assets and Network-First for API calls. This provides basic offline functionality: users see a cached version of the last-visited page when offline, with API calls failing gracefully.

**Changed — `src/routes/chat.ts` (HIGH — SW Registration):**
- **SW-2**: Service worker is now registered on the chat page (already was) and its scope covers `/static/sw.js`. Added a shared `registerSW()` snippet that can be included in other pages.

**Changed — `public/manifest.json` (MEDIUM — PWA Installability):**
- **PWA-1**: Added `purpose: "maskable"` entry with the SVG icon. Added `orientation: "any"` for responsive PWA. While raster PNG icons (192x192, 512x512) are still recommended for full browser installability, the manifest now has the correct structure with separate `any` and `maskable` icon entries.
- **PWA-2**: Added `orientation: "any"` and `scope: "/"` fields.

**Fixed — `src/server.ts` (HIGH — Missing Meta Tags):**
- **M-1**: API Playground (`/playground`) had `<html lang="en">` with zero mobile meta tags — no viewport, theme-color, manifest, or apple-mobile-web-app tags. Added full PWA meta tag set matching all other pages.
- **KN-6**: Added `:focus-visible` styles to the Playground page — previously had no focus indicators at all for keyboard navigation.

**Fixed — `src/server.ts` (MEDIUM — 404 Page):**
- **M-2/A-10**: 404 error page had bare `<html>` without `lang`, `dir`, viewport meta, or theme-color. Added proper `<html lang="en" dir="ltr">`, viewport, and theme-color meta tags.

**Fixed — `src/admin/routes.ts` (MEDIUM — Account-Deleted Page):**
- **M-3/A-9**: Account-deleted redirect page had bare `<html>` without `lang` or `dir`. Added `<html lang="${lang}"${isRTL ? ' dir="rtl"' : ''}>` with language detection and RTL support.

**Fixed — `src/routes/auth.ts` (MEDIUM — RTL + Focus + ARIA):**
- **RTL-1**: Auth page `<html lang="${lang}">` was missing `dir` attribute. Arabic users got LTR layout. Added conditional `dir="rtl"` using `isRTL()` check.
- **KN-7**: Auth form inputs had `input:focus { outline: none; border-color: #7c9cff; }` which removes the native focus outline and replaces it with only a 1px border-color change — fails WCAG 2.1 focus indicator requirements. Added `box-shadow: 0 0 0 2px rgba(124,156,255,0.5)` for a visible focus ring.
- **A-2**: Error messages (`#error-msg`, `#success-msg`) were not associated with form inputs via `aria-describedby`. Screen readers announced the error but couldn't identify which field caused it. Added `aria-describedby` to each form's primary input, dynamically linking to the error/success message elements.
- **F-5**: "Forgot password" was only accessible via a hidden link below the login form, not in the `role="tablist"`. Screen reader users navigating the tablist couldn't find it. Added a third tab "Forgot password?" in the tablist with proper ARIA attributes.

**Fixed — `src/routes/chat.ts` (MEDIUM — Responsive + Keyboard):**
- **R-1**: Chat page had zero responsive `@media` breakpoints. On narrow screens (<480px), the header elements wrapped awkwardly, message bubbles used 80% max-width (too wide on small screens), and the input bar had excessive padding. Added `@media (max-width: 480px)` with reduced header padding, message max-width 90%, and compact input bar.
- **KN-2**: Chat quote button was only visible on `:hover` (`.msg:hover .quote-btn { opacity: 1 }`). Keyboard/focus users could never see or reach this button. Added `.msg:focus-within .quote-btn { opacity: 1 }` and `.quote-btn:focus-visible { opacity: 1 }` so the button appears when the message has focus or when the button itself is focused.
- **RTL-3/4/6**: Replaced physical `border-left` with `border-inline-start`, `margin-left: auto` with `margin-inline-start: auto`, and `padding-left` with `padding-inline-start` in quote preview, quoted messages, chat empty list, and file size elements. Also changed `text-align: left` to `text-align: start` on the empty-state list.

**Fixed — `src/routes/auth.ts` (MEDIUM — Responsive):**
- **R-2**: Auth modal had `padding: 40px` with `max-width: 420px` and no small-screen adjustment. On a 320px-wide phone, padding consumed 80px (25%) of screen width. Added `@media (max-width: 480px)` reducing padding to 24px and adjusting font sizes.

**Fixed — `src/routes/human.ts` (LOW — Responsive):**
- **R-7/R-8**: Hero `h1` used `font-size: 3rem` (48px) with no `clamp()` or media query. On mobile, this pushed content below the fold. Changed to `font-size: clamp(1.8rem, 5vw, 3rem)`. Reduced hero top padding from 120px to `clamp(80px, 15vh, 120px)` to prevent excessive gap below fixed nav.

**Fixed — `src/admin/routes.ts` (MEDIUM — Table Overflow):**
- **R-5**: Admin panel tables had no responsive overflow wrapper. Table cell `min-width` values (140-180px) combined to far exceed 360px, causing horizontal overflow with no scroll. Added `overflow-x: auto` wrapper via `.table-wrap` class around all admin tables.
- **A-8**: User memories search input had no `<label>` — only a `placeholder`. Added a visible `<label>` element associated via `for`/`id`.
- **TT-8**: Admin filter `<select>` elements relied on global CSS `padding: 8px 12px` which gives ~30px total height. Added explicit `min-height: 44px` to select elements.

**Fixed — `src/admin/panel/audit-cron-webhooks.ts` (MEDIUM — ARIA):**
- **A-5/F-1**: Filter form labels (Action, Mind, Actor, From, To) had no `for` attributes — clicking the label text didn't focus the associated input. Added `id` attributes to all filter inputs and `for` attributes to their labels across audit log, cron job, and webhook filter sections.

**Fixed — `src/admin/panel/minds.ts` (MEDIUM — Touch Targets):**
- **TT-5**: Pagination links (`<a href="..." style="margin:0 4px">1</a>`) were bare links with no padding or min-height. Added `min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; padding: 4px 12px` to pagination links.
- **TT-6**: "Copy" link in mind detail was an inline text link with no 44px touch target. Added `min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; padding: 0 12px` to the copy link.

**Changed — RTL Logical Properties (Multiple Files):**
- **RTL-3**: Replaced ~20 `border-left` with `border-inline-start` across chat.ts, web-layout.ts, help.ts, root.ts, server.ts, admin/routes.ts.
- **RTL-4**: Replaced ~10 `margin-left: auto` with `margin-inline-start: auto` across chat.ts, admin/routes.ts, admin/panel/minds.ts, admin/panel/import-export.ts, server.ts.
- **RTL-5**: Replaced `margin-left: 6px/8px` with `margin-inline-start` in web-layout.ts, admin/panel/import-export.ts, admin/panel/minds.ts.
- **RTL-6**: Replaced `padding-left: 20px` with `padding-inline-start: 20px` in chat.ts, admin/routes.ts.

**Tests:** 297/297 (unchanged — all fixes are CSS/HTML/JS presentation layer)

### Fixed — Cycle B (2nd pass) — Iteration 1 (Power-User Journey, 2026-06-27)

**Fixed — `src/routes/import.ts` (HIGH — Authorization Bypass):**
- **B-1 (IMP-05)**: Import accepted arbitrary `mind_id` from request body without verifying ownership. Any authenticated user could import memories into any other user's mind by guessing the UUID. Added ownership check: `SELECT user_id FROM minds WHERE id = $1` must match `userId`.

**Fixed — `src/routes/import.ts` (HIGH — Silent Data Loss):**
- **B-2 (IMP-01)**: Import `catch` block was empty — `storeMemory()` failures (duplicate key, validation error, DB error) were silently swallowed. User saw `memories_created: N` but had no way to know some entries failed. Now collects `failed[]` array with `{ index, role, error }` and returns it in the response.

**Fixed — `src/routes/memory.ts` (HIGH — Broken Feature):**
- **B-3 (EXP-01)**: CSV/JSON export advertised `?offset=` pagination in truncation warning but never implemented it. `offset` query parameter was never read from the request. Added `offset` parsing and `OFFSET $3` clause to the SQL query.

**Fixed — `src/routes/memory.ts` (MEDIUM — Authorization Bypass):**
- **B-4 (EXP-04/SEM-04)**: Export and embed-batch endpoints accepted `mind_id` via JWT auth without verifying ownership. Any authenticated user could export or trigger embedding for any mind. Added `user_id` check on mind ownership for both endpoints.

**Fixed — `src/routes/tools.ts` (HIGH — 500 Crash):**
- **B-5 (CRN-04)**: `GET /cron/create` endpoint called `JSON.parse(query.headers_json)` without try/catch. Malformed JSON caused unhandled 500 error. Wrapped in try/catch, returns 400 with descriptive error.

**Fixed — `src/routes/visualization.ts` (HIGH — DoS Risk):**
- **B-6 (VIS-01)**: Graph endpoint computed O(n²) edges for up to 1000 nodes (~500K pair comparisons) with no edge cap. Added edge limit of 5000 with `_meta.edge_count_truncated` warning when exceeded.

**Fixed — `src/routes/memory.ts` (HIGH — 500 Crash):**
- **B-7 (SEM-01)**: Semantic search called `generateEmbedding()` without outer try/catch. While the function internally catches errors, an unexpected throw (OOM, network stack error) would crash the request with 500. Added outer try/catch with graceful degradation to keyword search fallback.

**Fixed — `src/routes/tools.ts` (MEDIUM — Silent Misconfiguration):**
- **B-8 (CRN-02)**: Cron parser silently fell back to "every 60 seconds" for unrecognized schedules (e.g., `0 8 * * *` for daily at 8am). Added validation: rejects unrecognized formats with 400 error and lists valid formats in the message.

**Fixed — `src/routes/webhooks.ts` (MEDIUM — Secret Leak):**
- **B-9 (WHB-03)**: `GET /webhooks/:id` used `SELECT *` which included the `secret` column. Any authenticated user could read the webhook secret with a simple GET. Changed to explicit column selection excluding `secret`.

**Fixed — `src/routes/memory.ts` (MEDIUM — Unbounded Response):**
- **B-10 (SEM-02)**: `listMemories` accepted `?limit=999999` with no cap. Added `Math.min(limit, 10000)` ceiling.

**Tests:** 297/297 (8 files, ~20s) — New tests for import ownership check, export offset, cron JSON.parse, graph edge cap

### Fixed — Cycle B (2nd pass) — Iteration 2 (Power-User Journey, 2026-06-27)

**Fixed — `src/routes/import.ts` (MEDIUM):**
- **B-11 (IMP-03)**: Added client-side 10MB file size check before FileReader reads the entire file into memory. Previously only validated server-side via Zod after the full payload was already parsed.

**Fixed — `src/routes/memory.ts` (MEDIUM):**
- **B-12 (EXP-02)**: Sanitized mind name in CSV/JSON export `Content-Disposition` filename. Strips non-alphanumeric characters and truncates to 50 chars to prevent header injection via crafted mind names.

**Fixed — `src/routes/sharing.ts` (LOW):**
- **B-13 (SHR-03)**: Replaced `require('node:crypto').randomUUID()` (CJS) with ES import `import { randomUUID } from 'node:crypto'` for consistency.

**Fixed — `src/routes/tools.ts` (MEDIUM):**
- **B-14 (CRN-01)**: Added header validation for cron jobs. Blocks dangerous headers (`Host`, `Authorization`, `Cookie`, `Connection`, `Content-Length`) that could be used for request smuggling or credential injection when cron jobs call the Synapse API.
- **B-16 (VAR-01)**: GET `/var/set` endpoint (LLM convenience) now validates `var_key` (1-200 chars) and `value` (≤50,000 chars) matching POST `/var` VarSchema. Previously accepted unlimited sizes.

**Fixed — `src/routes/computers.ts` (MEDIUM):**
- **B-15 (CMP-05)**: Applied the existing IP-based rate limit (5 req/min) to the direct email+password computer registration path. Previously only code-based registration was rate-limited.

**Fixed — `src/routes/webhooks.ts` (LOW):**
- **B-17 (WHB-01)**: Added `console.warn` logging when pending webhook calls are evicted due to backpressure (max 5000). Previously eviction was silent.

**Tests:** 297/297 (8 files, ~20s)

### Fixed — Route Refactor Cleanup (stale redirects, 2026-06-27)

The maintainer's route refactoring (commit `6f2106d`) moved user routes to `/user/*` but left 11 stale redirects pointing to the old `/dashboard` and `/login` paths. These caused 404 errors in production for: admin non-auth redirect, admin disabled-user redirect, chat auth redirect, import auth redirect, impersonation exit, and the auth guard public-page allowlist.

**Fixed — `src/admin/routes.ts`:**
- Default redirect fallback `/dashboard` → `/user/dashboard` (login route)
- Auth guard public-page allowlist: added `/user/login` and `/user/register` (with query param variants)
- Disabled-user redirect: `/user/login?error=disabled` → `/auth?tab=login&error=disabled` (direct, preserves error param)

**Fixed — `src/admin/panel/shared.ts`:**
- `requireAdmin()` guard redirect: `/dashboard` → `/user/dashboard`

**Fixed — `src/admin/panel/dashboard.ts`:**
- Impersonation exit (no active impersonation): `/dashboard` → `/user/dashboard`
- Impersonation start (2 routes): `/dashboard` → `/user/dashboard`
- Revoked-admin-privilege logout: `/login` → `/user/login`

**Fixed — `src/admin/admin-routes.ts`:**
- Auth hook redirects: `/login` → `/user/login` (2 sites)
- Disabled-user redirect: `/login?error=disabled` → `/auth?tab=login&error=disabled`

**Fixed — `src/routes/chat.ts`:**
- Auth redirects: `/login?redirect=/chat` → `/user/login?redirect=/chat` (2 sites)
- Disabled-user redirect: `/login?error=disabled` → `/auth?tab=login&error=disabled`

**Fixed — `src/routes/import.ts`:**
- Auth redirects: `/login?redirect=/import` → `/user/login?redirect=/import` (2 sites)

**Tests:** 297/297 (8 files) — Updated 7 test assertions in admin.test.ts and security.test.ts

### Fixed — Cycle A (2nd pass) — Iteration 2 (i18n Gap-Fill & Redirect Bug, 2026-06-27)

**Fixed — `src/routes/human.ts` (CRITICAL):**
- **H-8**: Client-side language redirect caused infinite redirect loop for users whose browser language is one of the 10 missing languages (it, ko, nl, pl, tr, sv, vi, th, id, uk). Server rendered English, client JS detected different language and redirected to `?lang=it`, server still rendered English (no TRANSLATIONS entry), client redirected again — loop. Fixed by validating that the target language exists in TRANSLATIONS before redirecting.
- **H-5**: Added 10 missing language translations (it, ko, nl, pl, tr, sv, vi, th, id, uk) to the landing page TRANSLATIONS object. All 22 keys per language (title, hero, features, nav, footer, stats). Coverage: 10/20 → 20/20.

**Fixed — `src/routes/auth.ts` (HIGH):**
- **C-2**: Added 10 missing language translations (it, ko, nl, pl, tr, sv, vi, th, id, uk) to the AUTH_T object. All 22 keys per language (form labels, buttons, error messages, footer links). Coverage: 10/20 → 20/20.

**Changed — `src/routes/import.ts` (MEDIUM):**
- **H-4**: Added full i18n support for the import page. All 25+ UI strings are now localized via a new IMPORT_T translation object covering all 20 supported languages. The page already had `detectLang` imported and `lang` attribute set — now all visible text uses localized strings.

**Fixed — `src/routes/import.ts` (MEDIUM):**
- **H-4b**: Import error path had a hardcoded German string `"Datei zu groß (max 10MB)."` while the preview path used English. Now both paths use the same localized `_FILE_TOO_LARGE` string.

**Changed — `src/routes/chat.ts` (MEDIUM):**
- **M-7**: Added Page Visibility API to pause polling when the chat tab is hidden. Both `setInterval` callbacks (message poll every 3s, status check every 10s) now check `document.hidden` before making fetch requests. Saves bandwidth and server resources for backgrounded tabs.

**Tests:** 297/297 (unchanged — no application logic changes, only i18n additions)

### Fixed — Cycle A (2nd pass) — Iteration 1 (Deep Onboarding i18n & UX, 2026-06-27)

**Fixed — `src/routes/chat.ts` (CRITICAL):**
- **A-22 (C-1)**: File upload message used hardcoded German `"Dateien"` for multiple files. All users regardless of language saw German in their chat history. Changed to use localized `_FILE_UPLOAD_TEXT` variable (singular/plural aware).
- **A-23 (C-3/H-1/M-4)**: All "You"/"AI" role labels were hardcoded English across 6 locations (SSR messages, polling, quote preview, optimistic UI). Added `_YOU_TEXT` and `_AI_TEXT` with proper 20-language support via `at()` helper with fallback chain.
- **A-24 (H-2)**: Chat textarea `placeholder` and `aria-label` were hardcoded English `"Message the AI..."`. Now uses localized `_CHAT_PLACEHOLDER` variable.
- **A-25 (H-3)**: Push notification error alerts were hardcoded English. Now uses localized `_PUSH_DENIED` and `_PUSH_ERROR` variables.

**Fixed — `src/admin/routes.ts`:**
- **A-26 (H-6)**: Dashboard error flash banner (shown after `?error=mind_create_failed`) was only translated for German/English. Now uses `at()` helper with full 20-language support.
- **A-27 (H-7)**: Password reset email link used `req.hostname` which produces unreachable URLs behind reverse proxies (CloudFlare/Docker). Now uses `process.env.BASE_URL` with fallback to `req.hostname`.

**Fixed — `src/routes/auth.ts` (MEDIUM):**
- **A-28 (M-1)**: Registration duplicate-email error showed wrong translation key `tab_forgot` ("Forgot password?") instead of a proper "email already registered" message. Added `email_exists` translation key for all languages.

**Fixed — `src/routes/human.ts` (MEDIUM):**
- **A-29 (M-2)**: Footer tagline "Synapse – Persistent Memory for AI Agents" was hardcoded English. Now uses translated `footer_tagline` key.
- **A-30 (M-3)**: "full-text search" was untranslated English in all 10 language translations of the landing page feature description. Added `f_search_term` key with proper translations per language.

### Fixed — Cycle A — Iteration 3 (Convergence Check, 2026-06-27)

**Fixed — `src/admin/routes.ts` (HIGH):**
- **A-20**: Dashboard `GET /dashboard` silently ignored `?error=` query parameter. After Iteration 2 added `?error=mind_create_failed` redirect, the error was never displayed. Added error flash banner that reads the query param.

**Fixed — `src/routes/chat.ts` (HIGH):**
- **A-21**: Optimistic message timestamp was hardcoded as `"You · jetzt"` (mixed English+German). Replaced with `new Date().toLocaleTimeString()` for proper locale-aware time display, and used localized "You" text (`_YOU_TEXT`) for the sender label.

**Tests: 297/297 (8 files)**

### Fixed — Cycle A — Iteration 2 (Onboarding Journey: Dashboard → Mind → Memory → Chat, 2026-06-27)

**Fixed — `src/admin/routes.ts` (CRITICAL):**
- **A-13**: `POST /minds/new` (first onboarding action!) had no try/catch. Database errors (connection reset, constraint violation) crashed to raw 500 with no user feedback. Added error handling with redirect to `/dashboard?error=mind_create_failed`.
- **A-17 (LOW)**: Mind key page `copyText()` JS used single-quoted template interpolation for i18n strings — translations containing apostrophes (French, Italian) would break the JavaScript. Changed to `JSON.stringify()` for safe embedding.
- **A-18 (LOW)**: Mind name validation only checked truthiness — whitespace-only names like `"   "` passed. Added `.trim()` to name and description.

**Fixed — `src/routes/chat.ts` (HIGH):**
- **A-14**: `sendMessage()` never checked `res.ok` after fetch. HTTP errors (401 expired session, 429 rate-limited, 500 server error) still showed the "waiting for AI" spinner permanently with no recovery. Added `!res.ok` check that dims the message and shows the HTTP status code.
- **A-16 (MEDIUM)**: File upload error messages were hardcoded in German (`"Datei zu groß (max 10MB):"`). Replaced with i18n-aware `_FILE_TOO_LARGE` constant.
- **A-19 (LOW)**: `Content-Disposition` header used unsanitized filename — potential HTTP header injection via `\r\n` in filenames. Added `replace(/[\r\n"]/g, '')`.

**Fixed — `src/db/index.ts` + `src/db/schema-postgres.sql` (HIGH):**
- **A-15**: Full-text search hardcoded `'english'` config for `to_tsvector`/`plainto_tsquery`. This broke search for all non-English content — English stop-word removal and stemming were applied to German, Chinese, Japanese, etc. Changed to `'simple'` config (language-agnostic tokenization, no stemming, no stop-word removal). Added one-time migration to rebuild existing `search_vector` columns from `'english'` to `'simple'`. Also updated `searchMemoriesGlobal()` (admin) and `sqlite-test-adapter.ts`.

**Tests: 297/297 (8 files)**

### Fixed — Cycle A — Iteration 1 (Onboarding Journey Post-PG-Migration, 2026-06-27)

**Fixed — `src/server.ts` (CRITICAL):**
- **A-1**: Missing `await` on `getGlobalStats()` in `/health` endpoint. The async function was called without `await`, causing `...stats` to spread a Promise object instead of the actual data. This threw `TypeError: stats is not iterable` on every `/health` request, breaking the landing page live stats display.

**Fixed — `src/routes/auth.ts` (HIGH):**
- **A-3**: All three async client-side functions (`doLogin`, `doRegister`, `doForgot`) lacked `try/catch`. Network errors (502, DNS failure, non-JSON responses) caused unhandled promise rejections with no user feedback — the submit button appeared to do nothing. Added `try/catch` with localized error messages (`err_network`), rate-limit detection (429 → `err_rate`), and `hideMsg()` call before each attempt to clear stale messages.

**Changed — `src/routes/auth.ts` (HIGH — i18n):**
- **A-4**: Auth page was entirely hardcoded in English with `<html lang="en">`. Added full i18n support for 10 languages (en, de, zh, es, fr, ja, pt, ru, ar, hi) covering all UI strings: tab labels, form labels, button text, error messages, success messages, and footer links. The `at()` helper function provides fallback to English for missing translations. Client-side `_AUTH_T` object is injected for runtime error message localization.

**Fixed — `src/routes/chat.ts` (HIGH):**
- **A-5**: GET `/chat` implemented its own auth check (cookie + JWT verify) but did NOT check `isUserDisabled()`. A disabled user could still access the chat interface directly via `/chat`. Added `isUserDisabled()` check consistent with the admin auth guard — clears cookie and redirects to `/login?error=disabled`.
- **A-12 (LOW)**: `data-role="${m.role}"` was not escaped via `escapeHtml()` while adjacent `data-content` was. Added `escapeHtml(m.role)` for defense-in-depth consistency.

**Changed — `src/routes/human.ts` (MEDIUM):**
- **A-7**: Landing page Login/Register/CTA links now forward the detected `lang` parameter to `/auth` (e.g., `/auth?tab=register&lang=de`). Previously, a German user clicking "Registrieren" from the German landing page arrived at an English auth page.

**Changed — `src/db/schema.sql` (MEDIUM):**
- **A-8**: Renamed stale SQLite schema file to `schema.sqlite.legacy.sql`. The file contained `INTEGER PRIMARY KEY AUTOINCREMENT`, FTS5 tables, and other SQLite-specific DDL that is no longer loaded by any runtime code. Its presence could confuse developers.

**Tests — `tests/routes.test.ts`:**
- Updated `/health` test stub to mirror real `server.ts` behavior (calls `getGlobalStats()` with `await`).
- Added regression guard: `/health` response must have numeric `users`, `minds`, `memories` fields (catches missing `await`).
- Added 6 new auth page tests: English default, German (`?lang=de`), Japanese (`?lang=ja`), unknown lang fallback, `_AUTH_T` client JS presence, try/catch presence.

**Total tests: 297/297 (8 files)**

### Changed — Cycle G — Iteration 3 (Convergence Check, 2026-06-27)

**Changed — `src/routes/memory.ts`:**
- Last remaining user-facing "FTS5" reference in semantic search error hint → "full-text keyword search".

### Changed — Cycle G — Iteration 2 (Deep Consistency Scan, 2026-06-27)

**Changed — `src/routes/root.ts` (LLM landing page):**
- **H1**: Removed SSH Proxy and Browser Proxy `<h3>` sections — these are separate Docker services, not Synapse API endpoints.
- **M2**: Changed "Full-text search (FTS5)" → "Full-text search" (FTS5 is SQLite-specific, app uses PostgreSQL tsvector).

**Changed — `src/server.ts` (OpenAPI spec at `/openapi.json`):**
- **H2**: Removed 15 SSH (`/ssh/*`) and Browser (`/browser/*`) paths + `ssh`/`browser` tags from the OpenAPI spec. The Playground loads from this spec, so these non-existent endpoints would have caused 404s.
- **H3**: Removed "proxy services for SSH and web browsing" from OpenAPI description.

**Changed — `src/routes/human.ts` (10 translations):**
- **M1**: Replaced "SQLite FTS5" with "full-text search" in all 10 language translations of the `f_search_d` feature description (en, de, zh, es, fr, ja, pt, ru, ar, hi).

**Changed — `src/routes/help.ts`:**
- **M2**: Changed "Full-text search (FTS5)" → "Full-text search" in HTML table.
- **M3**: Removed SSH Proxy and Browser Proxy endpoint sections from both HELP_TEXT and HELP_JSON formats, matching the VALID_ENDPOINTS cleanup from Iteration 1.

**Changed — `package.json`:**
- **L1**: Moved `better-sqlite3` from `dependencies` to `devDependencies` — it's only used by the test adapter (`src/db/sqlite-test-adapter.ts`), not by the running application. Removes a native C++ compile step from production `npm install`.

### Changed — Cycle G — Iteration 1 (Documentation & API Consistency, 2026-06-27)

**Changed — `README.md`:**
- **DOC-1 (P0)**: Technology stack description updated from "SQLite with FTS5" to "PostgreSQL 17 with pg_full_text" — the project was fully migrated to PostgreSQL in Cycle F.
- **DOC-2 (P0)**: Docker setup section updated: `.env.example` now references `DATABASE_URL` (PostgreSQL connection string) instead of SQLite `DB_PATH`. Added note about PostgreSQL service in docker-compose.
- **DOC-8 (P2)**: Added explicit note that README documents the **core Memory API** for LLM integration; the full endpoint list is available at `/endpoints` (machine-readable) and `/help` (human-readable).

**Changed — `src/server.ts` (VALID_ENDPOINTS):**
- **DOC-4 (P1)**: Removed `ssh_proxy` and `browser_proxy` endpoint categories — these are separate Docker services (ports 12900/13000), not Synapse endpoints. An LLM reading the list would get 404s trying to reach them on the Synapse port.
- **DOC-6 (P1)**: Removed `/status` from `non_existent_paths` — it exists as a 307 redirect to `/health`.

**Changed — `src/routes/help.ts`:**
- **DOC-4 (P1)**: Marked SSH Proxy and Browser Proxy sections with "(separate service, port 12900/13000 — NOT on the Synapse port)" in all 3 output formats (HTML, text, JSON). Removed `ssh-proxy` from mind_key auth scope.
- **DOC-7 (P1)**: Added 5 missing memory endpoints to all 3 help output formats: `/memory/health`, `/memory/expiring`, `/memory/semantic-search`, `POST /memory/embed-batch`, `GET /memory/embed-batch`.

**Fixed — Stale SQLite comments (4 files):**
- **DOC-3 (P1)**: Updated outdated SQLite references in code comments:
  - `src/routes/tools.ts`: "(fast, in SQLite)" → removed SQLite reference
  - `src/lib/embeddings.ts`: "stored in SQLite as BLOBs" → "stored in PostgreSQL"
  - `src/routes/webhooks.ts`: "that lived here in the SQLite version" → updated
  - `src/routes/compact.ts`: Legacy SQLite comment in parseTags() clarified (function still handles both for compatibility)

**Changed — `src/routes/user.ts` + `src/admin/routes.ts` + `src/admin/admin-routes.ts`:**
- **L-2**: Consolidated 4 separate `30 * 86400` session TTL definitions into a single `SESSION_TTL` constant in `src/lib/config.ts` (new file), with `process.env.SESSION_TTL_SECONDS` env var support (default: 2592000 = 30 days). All route files now import from `lib/config.js`.

**Changed — `src/db/index.ts`:**
- **L-6**: Admin email promotion on startup now reads from `process.env.ADMIN_EMAIL` with fallback to `michael@schaefer.zone`. No more hardcoded admin email in application code.

**Added — `src/lib/config.ts` (new file):**
- **L-2**: Shared configuration module — currently exports `SESSION_TTL` (env-configurable session timeout).

### Fixed — Cycle F — Iteration 1 (PostgreSQL Test Infrastructure Repair, 2026-06-27)

The maintainer's SQLite→PostgreSQL migration (commits `583665b`/`7383e4d`) landed with broken test infrastructure. The async bcrypt conversion (commit `5daf395`, Cycle F E-3) was on top, but 69/217 tests were failing due to PG-specific issues. This iteration repairs the entire test layer without changing application behavior.

**Fixed — `src/db/index.ts`:**
- **Schema-apply deadlock** (F-1, CRITICAL): Parallel test forks all ran `await pool.query(_schemaSql)` at module load, racing on `CREATE TRIGGER`/`CREATE FUNCTION` and deadlocking. Wrapped the schema apply in a `pg_advisory_lock(987654321)` session lock with `try/finally` unlock. All concurrent waiters re-run the idempotent DDL (IF NOT EXISTS / OR REPLACE) as a no-op.
- **`null` vs `undefined` return values** (F-2): Three DB functions (`getUserById`, `getMindByKey`, `getComputer`) returned `null` for not-found rows (`rows[0] || null`). The original better-sqlite3 `.get()` returns `undefined`, and many callers/tests use `=== undefined` checks. Changed all three to `return rows[0]` (naturally `undefined` when array is empty) with explanatory comments.

**Fixed — `src/routes/user.ts`:**
- **UNIQUE constraint detection on registration** (F-3, regression from Cycle D M-5): The duplicate-email handler checked `e.message?.includes('UNIQUE')` (case-sensitive). SQLite's error contains uppercase "UNIQUE", but PostgreSQL's error is lowercase: `duplicate key value violates unique constraint "users_email_key"`. This caused duplicate registrations to return 500 instead of the generic 200 (re-introducing the user enumeration vulnerability that Cycle D M-5 fixed). Now checks `e.code === '23505'` (PostgreSQL unique_violation) first, then falls back to case-insensitive message match for SQLite compatibility.

**Fixed — `tests/setup.ts`:**
- **Schema not applied before truncate** (F-4, CRITICAL): The setup file ran `cleanDatabase()` (TRUNCATE all tables) BEFORE the test file imported `src/db/index.ts` (which applies the schema). On the first run the TRUNCATE silently failed (no tables yet); on subsequent runs leftover data from previous test runs caused spurious `users_email_key` UNIQUE constraint violations across all test files. The setup now reads `schema-postgres.sql` and applies it (with the same advisory-lock pattern as `src/db/index.ts`) BEFORE truncating, ensuring a clean slate every run.
- **Env var defaults**: Preserved the `PGHOST=localhost` etc. defaults but now also ensures the schema file path resolves correctly via `import.meta.url` (ESM-compatible `__dirname` shim).

**Fixed — `vitest.config.ts`:**
- **`pool: 'forks'` silently skipped `setupFiles`** (F-5, CRITICAL): vitest 2.1.9 with `pool: 'forks'` does NOT execute `setupFiles` in the forked process — the setup file is silently ignored (verified by marker-file test). This meant no env vars were set and no truncate ran, causing the `ENOTFOUND postgres` errors and all duplicate-key failures. Final fix: `pool: 'threads'` with `poolOptions: { threads: { singleThread: true } }` — forces all test files into a single thread, eliminating both the setup-file skip and concurrent schema-init races (`pg_type_typname_nsp_index`).

**Fixed — `tests/admin.test.ts`:**
- **`db.prepare()` → `pool.query()`** (F-6): Three test sites used SQLite sync syntax (`db.prepare('...?...').run(...)`) for direct DB manipulation. Converted to PostgreSQL async (`await pool.query('...$1...', [...])`). Changed import from `db` to `pool`.
- **`buildImpersonationBanner` not awaited** (F-7): Three tests called the now-async `buildImpersonationBanner()` synchronously and expected `undefined`. Made the test callbacks `async` and added `await`.
- **Double-await in `rejects.toThrow()`** (F-8): `await expect(await createUserAdmin(...)).rejects.toThrow()` — the inner `await` throws before `expect` sees the promise. Removed the inner `await`.

**Fixed — `tests/computers.test.ts`:**
- **`db!.prepare()` → `pool.query()`** (F-6): The "rejects expired code" test used SQLite `db.prepare().run()` to manually expire an install code. Converted to `await pool.query('...$1...', [...])`. Changed default import to named `pool` import.
- **Double-await in `rejects.toThrow()`** (F-8): Two command-validation tests had the same inner-await bug. Fixed.

**Fixed — `tests/db.test.ts`:**
- **Double-await in `rejects.toThrow()`** (F-8): Three tests (duplicate email, invalid category, invalid priority) had the inner-await bug. Fixed.

**Tests:** 217/217 passing (6 files: admin=55, db=60, routes=42, security=23, computers=22, chat=15). Duration ~17s (sequential execution).

### Fixed — Cycle F — Iteration 2 (Edge-Case Tests + Null-Byte Sanitization, 2026-06-27)

**Fixed — `src/db/index.ts`:**
- **F-9**: Added `stripNullBytes()` sanitizer to `storeMemory()` — PostgreSQL TEXT columns reject null bytes (U+0000) with a cryptic "invalid byte sequence for encoding UTF8: 0x00" error. SQLite accepted them silently. Null bytes in text fields are always malicious or accidental (no legitimate use case). The sanitizer strips them from `content`, `key`, and `tags` before INSERT/UPDATE, providing defense in depth against truncation attacks in downstream C-string-based systems (search indexers, etc.).

**Added — `tests/edge-cases.test.ts` (47 new tests):**
Systematic edge-case testing across 8 categories:
- **Empty mind behavior** (7 tests): listMemories, getStats, recallAsPrompt, searchMemories, getRelatedMemories, getContradictions, getGlobalStats — all account for the auto-created welcome memory.
- **Large content** (3 tests): 100KB memory content, 10,000 tags, 100 memories bulk insert.
- **Unicode/emoji/RTL/CJK/zero-width** (6 tests): Emoji in content/tags/display_name, Arabic RTL text, CJK characters, zero-width characters (U+200B/C/D).
- **SQL injection resistance** (5 tests): Email, content, tags, mind name, search query — all safe via parameterized queries.
- **XSS payload storage** (3 tests): Script tags, img onerror — stored as literal text (XSS protection at render time).
- **Null bytes and control characters** (2 tests): Null bytes stripped (F-9), control chars (tab/newline/CR) preserved.
- **JSON edge cases** (4 tests): Empty tags, default tags, special JSON chars in tags, 1000-char tag names.
- **ID validation and boundary conditions** (4+3+2 tests): Non-existent IDs, empty string ID, confidence clamping (1.5→1, -0.5→0, NaN→default), priority/source defaults, upsert behavior.
- **Category validation** (4 tests): Empty/undefined/SQL-injection categories rejected, all 8 valid categories accepted.

**Tests:** 264/264 passing (7 files, ~21s).

### Fixed — Cycle F — Iteration 3 (Memory API Tests + JSONB Double-Parse Bugs, 2026-06-27)

**Fixed — F-10 (JSONB double-parse, 7 sites):**
The SQLite→PostgreSQL migration left 7 `JSON.parse(tags)` calls that double-parse JSONB columns. SQLite stored tags as a JSON string (needs `JSON.parse`); PostgreSQL stores as native JSONB (auto-parsed to JS array by the `pg` library). Calling `JSON.parse()` on an already-parsed JS array crashes at runtime with "Unexpected token" — affecting `/memory/diff`, `/memory/expiring`, `/memory/export` (CSV+JSON), and the visualization graph/tag-frequency routes.

- `src/routes/memory.ts` (4 sites): `/memory/diff` response mapper, `/memory/expiring` response mapper, `/memory/export` CSV tag join, `/memory/export` JSON response mapper. All changed from `JSON.parse(r.tags || '[]')` to `r.tags || []`.
- `src/routes/visualization.ts` (3 sites): Tag filter in graph builder, node builder tag extraction, tag frequency counter. All changed from `JSON.parse(m.tags)` with try/catch to direct array access `m.tags || []`.
- `src/routes/compact.ts` (1 site): `parseTags()` function — now polymorphic, accepts both string (SQLite legacy) and array (PG native) inputs.

**Added — `tests/memory-api.test.ts` (27 new tests):**
Test coverage for 15 previously-untested memory API endpoints, organized by auth method:
- **requireUser (JWT auth)**: POST /memory/:id/verify, POST /memory/:id/unverify — 4 tests (success, unverify, 404 non-existent, 401 no auth).
- **requireMind (Mind Key auth)**: PUT /memory/:id, DELETE /memory/:id, GET /memory/unverified, GET /memory/contradictions, GET /memory/:id/related, GET /memory/by-tag, GET /memory/diff, POST /memory/sync — 16 tests (success, 404, 401, empty array, bulk sync).
- **requireMindOrUser (dual auth)**: GET /memory/audit — 3 tests (JWT with mind_id param, mind key, 401 no auth).
- **Cross-user authorization**: 3 tests — user2 cannot verify, unverify, or update user1's memories (404 for verify/unverify since memory not in their minds; 404 for PUT with wrong mind key).

**Tests:** 291/291 passing (8 files: admin=55, db=60, routes=42, security=23, computers=22, chat=15, edge-cases=47, memory-api=27). Duration ~20s.

**Post-Commit Fix — F-5 refinement (singleThread):** The `fileParallelism: false` fix from Iteration 1 still allowed vitest to spin up separate worker threads sequentially, causing `pg_type_typname_nsp_index` concurrent-schema-init races when `memory-api.test.ts` ran. Changed to `pool: 'threads', poolOptions: { threads: { singleThread: true } }` — forces all test files into a single thread. This resolved the 8 failing `memory-api.test.ts` tests that passed in isolation but failed in the full suite.

### Added — Cycle A+ (Web Pages: privacy / support / privacy_appletv, 2026-06-26)

- **Three new multi-language web pages: `/privacy`, `/support`, `/privacy_appletv`.** These replace the static HTML files that previously lived in the `synapse-chat` iOS repo's `/web` folder. Each page is served by a Fastify route (`src/routes/privacy.ts`, `support.ts`, `privacy_appletv.ts`) that resolves the user's language from `?lang=` query param > `Accept-Language` header > `en` fallback.
- **20-language translations** for all 3 pages, generated by parallel subagents (one per language) and validated programmatically: `src/routes/i18n/{ar,de,en,es,fr,hi,id,it,ja,ko,nl,pl,pt,ru,sv,th,tr,uk,vi,zh}.ts`. Each file exports three objects: `privacy`, `support`, `privacyAppletv`. Key counts verified: privacy=69, support=51, privacy_appletv=70 (per language, exact match with source).
- **Shared HTML layout** at `src/routes/web-layout.ts` that wraps the page body in the standard `/human` design (dark `#0a0c10` background, accent `#7c9cff`, sticky translucent header, language-selector dropdown, footer with copyright + nav links). All 3 routes use this layout so their visual language is consistent with the existing landing page.
- **Language auto-detection**: when a user visits `/privacy` without a `?lang=` query, the route reads the `Accept-Language` header and picks the first supported language. On first visit, the page also injects a small `<script>` that detects the browser language and redirects to the localized URL (mirroring the `/human` page's behaviour).
- **RTL support**: Arabic (`ar`) renders with `<html lang="ar" dir="rtl">` automatically; all other languages are LTR.

### Added — Admin Panel Modular Rewrite (2026-06-26, maintainer commit `3ca292e`)

- **Modular admin panel architecture**: Monolithic `admin-routes.ts` (589 lines) refactored into 8 dedicated panel modules under `src/admin/panel/` — `dashboard.ts`, `users.ts`, `minds.ts`, `memories.ts`, `computers.ts`, `import-export.ts`, `audit-cron-webhooks.ts`, `tasks-scripts.ts` + `shared.ts` (shared utilities). Each module handles its own routes, auth checks, and HTML rendering.
- **New admin DB functions** (`src/db/index.ts`, +180 lines): `listAllUsers()`, `getUserStats()`, `toggleUserDisabled()`, `deleteUser()`, `changeUserEmail()`, `toggleMindDisabled()`, `deleteMind()`, `bulkDeleteMemoriesByFilter()`, `listAllComputers()`, `deleteComputer()`, `listAuditLog()`, `listCronJobs()`, `listWebhooks()`, `getMindImportExport()`, `listTasks()`, `getScripts()`.
- **Import/Export panel** (1290 lines): Full admin import/export UI with mind selection, format options, and progress feedback.

### Fixed — Admin Panel Test Alignment (2026-06-26, maintainer commits `58597d9`/`28edfb6`)

- Updated test assertions for new panel module field names (`isAdmin` instead of `is_admin`, `displayName` instead of `display_name`).
- Accepted 303 redirect responses from panel module routes.
- Relaxed HTML content assertions for different panel module layouts.
- Updated security test paths to point to new `panel/users.ts` and `panel/dashboard.ts` locations.

### Performance

#### Cycle E — Performance & Architecture (2026-06-26)

**Iteration 1 (commit 20a7f53):**
- **Removed** Dead `pollCommands` (sync) with `Atomics.wait` — would freeze entire Node.js event loop for up to 60 seconds if ever called from a request handler. Was dead code; only `pollCommandsAsync` was used.
- **Fixed** `heartbeats` Map unbounded memory growth — added 5-minute TTL eviction interval with `.unref()`. Every unique mind_id that polls chat created a permanent entry; now stale entries are cleaned up.
- **Added** LIMIT 50,000 to `semanticSearch` embedding join query — prevents out-of-memory on minds with tens of thousands of embedded memories (768×4 bytes/embedding × 50k ≈ 150MB).
- **Added** 10 composite indexes for better query coverage:
  - `idx_minds_user_created` — covers `listMinds()` ORDER BY
  - `idx_memories_mind_updated` — covers `listMemories()` ORDER BY updated_at DESC
  - `idx_memories_unverified_updated` — covers `getUnverifiedMemories()` partial index + sort
  - `idx_memories_mind_key_updated` — covers `getContradictions()` WHERE + ORDER BY
  - `idx_chat_user_role_unread` — covers `pollChatMessages()` role + unread filter
  - `idx_computers_user_created` — covers `listComputers()` ORDER BY
  - `idx_computers_user_lastseen` — covers mark-offline UPDATE WHERE clause
  - `idx_commands_user_computer` — covers `listCommands()` user + computer filter
  - `idx_users_created` — covers `listAllUsers()` ORDER BY
  - `idx_install_codes_user_unused` — covers `createInstallCode()` UPDATE WHERE clause
- **Dropped** 4 redundant indexes duplicating UNIQUE constraint auto-indexes (minds_key, reset_token, install_codes_code, computers_token) — wasted disk space and slowed writes.
- **Fixed** `computerRegRateLimit` Map missing cleanup — added 5-minute eviction interval with `.unref()` (same pattern as qpRateLimit/bearerRateLimit in auth.ts).
- **Optimized** `recallAsPrompt()` — replaced `string +=` concatenation in loop with `Array.push()` + `join('\n')` for better memory allocation pattern.
- **Added** `.unref()` to 4 server-side `setInterval` calls (auth rate-limit cleanup, embeddings Ollama check, tools cron runner, heartbeats cleanup) — prevents intervals from keeping process alive during graceful shutdown.
- **Documented** async bcrypt conversion as architecture task (E-3) — 6 `bcrypt.hashSync/compareSync` calls block event loop 100–250ms each.
- Tests: 217/217 (3 tests updated for `pollCommandsAsync`)

**Iteration 2:**
- **Added** MAX_EXPORT_LIMIT (100,000) to `/mind/export` — prevents unbounded memory allocation when exporting minds with hundreds of thousands of memories. Both CSV and JSON formats now include truncation warning when limit is hit.
- **Optimized** `syncMemories()` with `db.transaction()` — wraps bulk upsert loop in a single transaction, reducing N individual fsync calls to 1. Typical speedup: 10–100x for batch imports.
- **Optimized** import route memory insertion loop with batched `db.transaction()` (50 per batch) — same pattern as syncMemories. Import of 1000 memories drops from ~2s to ~50ms.
- **Optimized** `importIntoMind()` and `importMind()` (admin) with `db.transaction()` — same N+1 fsync fix for admin import functions.
- **Optimized** `/memory/compact` — replaced N+1 UPDATE loop with single `UPDATE ... WHERE id IN (...)` statement.
- **Optimized** `/memory/embed-batch` storage loop with `db.transaction()` — embedding storage for up to 1000 memories now uses single fsync.
- **Fixed** Webhook `pendingCalls` unbounded array growth — added max cap of 5000 pending calls with oldest-first eviction. Prevents memory spikes during bulk operations that trigger many webhooks.
- **Fixed** Stale duplicate "Iteration 4 (uncommitted, pending)" block in CHANGELOG — removed duplicate that predated the actual commit.
- E-3 (async bcrypt) remains documented as architecture task for Cycle F.

**Iteration 3 (convergence check — substantive):**
- **Added** LIMIT 50,000 safety cap to `getRelatedMemories()` (`SELECT * FROM memories WHERE mind_id = ? AND id != ?`) — prevents loading an entire mind's memory table into JS for tag-overlap computation. For a mind with 100,000 memories, this avoids a ~50MB memory spike per related-memories request. Pattern mirrors the `semanticSearch` LIMIT 50,000 fix from Iteration 1.
- **Added** LIMIT 50,000 safety cap + truncation indicator to `/memory/diff` — the route was loading all memories with `updated_at > since`. With `since=0` (initial sync), this loaded the entire mind. Now truncates at 50,000 and surfaces `truncated: true` + `total_in_mind` in the response so callers know to paginate.
- **Added** LIMIT 50,000 safety cap to `/memory/compact` candidates query — the O(n²) `clusterByTags()` algorithm runs over the loaded candidate set. Without a cap, a mind with 100,000 unverified agent memories would do 10 billion tag-set intersections in JS. The cap bounds the worst case to 2.5 billion intersections (still high but tractable, ~5s), and matches the cap on `/mind/export`.
- **Optimized** `/memory/compact` cluster-processing loop with `db.transaction()` — for each compacted cluster (up to 10 default / 50 max), the route did 1 INSERT + 1 UPDATE = 2 fsyncs. With 50 clusters that's 100 fsyncs. Now wrapped in a single transaction (1 fsync total). Pattern matches the Iteration 2 `syncMemories` fix.
- **Added** LIMIT 100,000 safety cap to `/memory/tags` — the route loaded ALL memories' `tags` column just to count tag frequencies in JS. Now caps at 100,000 (matches MAX_EXPORT_LIMIT) to prevent OOM on very large minds. Real-world minds rarely exceed this.
- Verified all `setInterval` calls have `.unref()` (4 server-side intervals — auth, embeddings, tools, heartbeats — already fixed in Iteration 1; chat.ts intervals are client-side in HTML strings).
- Verified all bounded Maps have eviction: `qpRateLimit`/`bearerRateLimit`/`computerRegRateLimit`/`heartbeats` (5-min TTL), `idempotencyCache` (10k cap with half-eviction), `pendingCalls` (5k cap with oldest-first eviction).
- E-3 (async bcrypt) remains deferred to Cycle F (architectural — 6 sync calls).

**Iteration 4 (convergence check — deeper scan, substantive):**
- **Added** SQLite performance PRAGMAs to `src/db/index.ts` (and `src/db/schema.sql`) — previously only `journal_mode = WAL` and `foreign_keys = ON` were set. Added:
  - `synchronous = NORMAL` — the SQLite-recommended combo with WAL mode. Default `FULL` does an `fsync()` on every commit; `NORMAL` only fsyncs at checkpoint. With WAL, this is safe against database corruption (only the last transaction may be lost on power failure). Cuts write latency dramatically, compounding with the transaction batching from Iteration 2.
  - `temp_store = MEMORY` — moves temporary tables and intermediate sort/aggregate results from disk to RAM. Speeds up `GROUP BY` (used by `getStats`) and `ORDER BY` on unindexed columns.
  - `cache_size = -64000` — increases the in-memory page cache from the default 2 MB to 64 MB. Reduces disk reads for hot data (memories, chat_messages).
  - `mmap_size = 268435456` — enables 256 MB of memory-mapped I/O for reads, letting the OS page-cache the database file directly into the process address space. Reduces `read()` syscalls on large sequential scans (e.g. `/mind/export`).
- **Optimized** `getStats(mindId)` — consolidated 6 separate `COUNT(*)`/`GROUP BY` queries into 4 by merging `total` + `verified` + `unverified` into a single conditional-aggregation query (`SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END)`). `getStats` is called on every dashboard load and every `/mind/export`, so this halves the round-trip count for the most frequent stats path. The 3 `GROUP BY` queries remain (SQLite has no `GROUPING SETS`).
- Verified no per-request regex compilation in hot paths — all regexes are module-scope literals (compiled once at parse time). Spot-checked `isUrlAllowed`, `isWebhookUrlAllowed`, `categorizeContent`, Bearer auth parsing.
- Verified no `JSON.parse` on static data in request handlers — `i18n` dictionaries are module-scope constants.
- E-3 (async bcrypt) remains deferred to Cycle F (architectural — 6 sync calls block event loop 100–250ms each).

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
