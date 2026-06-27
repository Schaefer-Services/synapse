# Synapse Code-Qualitäts-Review — Fortschrittsdokument

> Persistente Handover-Datei für rotierende User-Journey-Methodik.
> Wird zu Beginn jedes Zyklus gelesen und am Ende aktualisiert.

---

## Zyklus-Historie

### Zyklus A — User-Journey: Onboarding  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-25 (manuell angestoßen)
- **Iterationen**: 1 von 5 (konvergiert)
- **Commit**: `8ac2f1d` auf `main`
- **CI-Pipeline**: #95 — **success**
- **Produktions-Verifikation**: ✅ per agent-browser bestätigt

#### Durchlaufene Journey
Landing (`/human`) → Register (`/auth?tab=register`) → Dashboard (`/dashboard`) →
Create Mind → Mind Key Page (`/minds/:id/key`) → Store Memory → Recall + Search → Chat (`/chat`)

#### Gefundene & behobene Issues
| # | Issue | Fix |
|---|-------|-----|
| 1 | `/auth?tab=register` ignoriert — Nutzer landet auf Login-Tab | `initialTab` server-side Variable |
| 2 | Dashboard: hartcodierter deutscher Hint | `t()` + `detectLang(req)` |
| 2b | Dashboard: keine Onboarding-Hilfe für 0-Mind-Nutzer | Grüner Onboarding-Banner |
| 3 | Mind-Key-Seite: Key nicht kopierbar | Copy-Buttons + execCommand-Fallback |
| 4 | Chat: leere Seite + kryptisches "never" | Empty-State + Waiting-Indikator |

---

### Zyklus B — User-Journey: Power-User  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-25 22:55 – 2026-06-26 00:05 (Cron #232078, 3 Iterationen)
- **Iterationen**: 3 von 5 (konvergiert)
- **Commits**: `973ee67`, `3e47dd4`, `7a9f5bb` auf `main`
- **CI-Pipelines**: #102, #104, #105 — alle **success**
- **Tests**: 190/190 (63 neue Tests seit Zyklus A)

---

### Zyklus C — User-Journey: Mobile/PWA & Accessibility  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-26 (Cron)
- **Iterationen**: 1 (konvergiert)

---

### Zyklus D — Sicherheits-Audit  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-26 (Cron)
- **Iterationen**: 4 (manuell angestoßen nach Konvergenz + 1 Deeper Scan)

---

### Zyklus E — Performance & Architektur  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron)
- **Iterationen**: 4

---

### Zyklus F — Tests & Edge-Cases  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron #234390/#234617, manuell fortgesetzt)
- **Iterationen**: 3 von 3 (alle substantiell)
- **Commits**: `2db6769`, `de2f8c7`, `13f80b8` auf `main`
- **Tests**: 291/291 (217 original + 47 edge-case + 27 memory-API)

#### Erkannte neue Muster
- F-10 (JSONB Double-Parse): PG JSONB auto-parsed, `JSON.parse()` crashes. 7 Fundstellen.
- F-9 (Null-Bytes): PG TEXT rejects null-bytes. `stripNullBytes()` sanitizer added.
- vitest 2.1.9 `pool: 'forks'` skips setupFiles silently.

---

### Zyklus G — Dokumentation & API-Konsistenz  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (vorheriger Kontext)
- **Iterationen**: 3 von 3 (konvergiert)
- **Commits**: `c9e955b`, `e583020`, `95ff472` auf `main`
- **Tests**: 291/291

---

### Zyklus A (2nd pass) — User-Journey: Onboarding  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron #234617)
- **Commit**: `ad0734c` auf `main`
- **Tests**: 297/297

---

### Zyklus B (2nd pass) — User-Journey: Power-User  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron #234617, 3 Iterationen)
- **Commits**: `56ec8c7`, `7bb3a55`, `b747c4a` auf `main`
- **Tests**: 297/297

#### Erkannte neue Muster
- M-28 (Auth-Z-Graph-Lücke): mind_id endpoints ohne Ownership-Check.
- M-29 (GET-Endpoints überspringen Validierung).
- M-30 (Cron-Parser zu fehlfreundlich).

---

### Zyklus C (2nd pass) — Mobile/PWA & Accessibility  ✅ ABGESCHLOSSEN (2 Iterationen, konvergiert)
- **Datum**: 2026-06-27 (Cron #234617)
- **Iterationen**: 2 von 3 (Iter 1: 20 Fixes, Iter 2: 21 Fixes → konvergiert)
- **Commits**: `89c7420` (Iter 1), `3bfe160` (Iter 2) auf `main`
- **Tests**: 297/297 (8 Dateien, ~20s)

#### Iteration 1 — Deep Mobile/PWA/Accessibility Audit (20 Fixes, 16 Dateien)

| # | Schwere | Issue | Fix |
|---|---------|-------|-----|
| SW-1 | 🔴 HIGH | Service Worker hat KEIN Caching — PWA offline nutzlos | `install` + `fetch` Handler: Stale-While-Revalidate |
| PWA-1 | 🔴 HIGH | Manifest nur SVG-Icons — Browser verweigert PWA-Install | Maskable-Icon-Eintrag |
| M-1 | 🔴 HIGH | Playground fehlt ALLE Mobile-Meta-Tags | Viewport, theme-color, manifest, etc. |
| R-1 | 🔴 HIGH | Chat hat NULL responsive Breakpoints | `@media (max-width: 480px)` |
| R-5 | 🔴 HIGH | Admin-Tabellen überlaufen auf Mobile | `.table-wrap { overflow-x: auto }` |
| KN-2 | 🔴 HIGH | Quote-Button nur per `:hover` sichtbar | `:focus-within` + `:focus-visible` |
| RTL-1 | 🔴 HIGH | Auth-Seite fehlt `dir` Attribut für Arabisch | `isRTL()` Check |
| M-2 | 🟡 MEDIUM | 404-Seite: bare `<html>` ohne lang/dir/meta | Vollständige Meta-Tags |
| M-3 | 🟡 MEDIUM | Account-deleted-Seite: bare `<html>` | lang, dir, viewport, theme-color |
| KN-6 | 🟡 MEDIUM | Playground hat keine Focus-Visible-Styles | Hinzugefügt |
| KN-7 | 🟡 MEDIUM | Auth-Input Focus entfernt Outline | `box-shadow: 0 0 0 2px` |
| A-2 | 🟡 MEDIUM | Fehler-Meldungen nicht mit aria-describedby verknüpft | Alle Inputs bekommen `aria-describedby` |
| A-5 | 🟡 MEDIUM | Admin-Filter-Labels ohne `for` Attribut | 9 Labels mit `for`/`id` |
| A-8 | 🟡 MEDIUM | Memories-Such-Input hat nur Placeholder | Sichtbares `<label for>` |
| F-5 | 🟡 MEDIUM | "Passwort vergessen" nicht in Tablist | Dritter Tab in `role="tablist"` |
| PWA-2 | 🟡 MEDIUM | Manifest fehlt `orientation` und `scope` | Hinzugefügt |
| R-2 | 🟡 MEDIUM | Auth-Modal hat keine Small-Screen-Anpassung | `@media (max-width: 480px)` |
| R-7/R-8 | 🟢 LOW | Hero h1 ist 3rem ohne clamp | `clamp(1.8rem, 5vw, 3rem)` |
| TT-5/6 | 🟢 LOW | Pagination/Copy-Links unter 44px | `min-height/min-width: 44px` |
| RTL-3/4/5/6 | 🟢 LOW | ~20+ physische CSS-Eigenschaften | Alle zu logischen Eigenschaften |

#### Iteration 2 — Mobile/PWA/Accessibility Roundup (21 Fixes, 11 Dateien)

| # | Schwere | Issue | Fix |
|---|---------|-------|-----|
| SW-2 | 🔴 HIGH | Service Worker nur auf /chat registriert — andere Seiten kein Offline | SW Registration in shell() + import.ts; Service-Worker-Allowed: / Header; erweiterte Pre-Cache-Liste |
| R-4 | 🟠 HIGH | Playground 380px Sidebar, nur 768px Breakpoint — Tablet 37-50% Sidebar | `@media (max-width: 1024px)` → 280px Sidebar |
| R-9 | 🟠 HIGH | Token Input hardcoded 300px | `width: min(300px, 100%)` |
| R-3 | 🟡 MEDIUM | Import-Seite hat NULL @media Breakpoints | `@media (max-width: 600px/480px)` |
| R-6 | 🟡 MEDIUM | Admin Shell einzelner 700px Breakpoint | `@media (max-width: 900px)` Zwischen-Breakpoint |
| TT-1/TT-2 | 🟡 MEDIUM | Verify/Unverify Buttons visuell winzig (0.72em, 3px 8px) | Neue `.btn-sm` CSS-Klasse (0.82em, 4px 12px) |
| TT-3 | 🟡 MEDIUM | Dashboard Browse/Key Buttons winzig (0.8em, 4px 8px) | `.btn-sm` Klasse |
| TT-8 | 🟡 MEDIUM | Admin Selects unter 44px (nur teilweise gefixt) | `min-height: 44px` auf Basis-Regel |
| A-9 | 🟡 MEDIUM | 404-Seite `lang="en"` hardcoded | `detectLang(req)` + `dir` |
| F-6 | 🟡 MEDIUM | Import Format-Select Double-Label (sr-only + aria-label) | `aria-label` entfernt |
| F-7 | 🟢 LOW | Import Form keine Required-Indikatoren | `required` + `<span class="required">*</span>` |
| RTL-Callout | 🟢 LOW | Callout-Boxen border-radius: 0 8px 8px 0 (physisch) | `border-start-end-radius` / `border-end-end-radius` |
| RTL-Chat | 🟢 LOW | Chat-Bubbles border-bottom-left/right-radius (physisch) | `border-end-end-radius` / `border-end-start-radius` |
| RTL-Table | 🟢 LOW | Tabellen text-align: left (physisch) | `text-align: start` |
| RTL-CTA | 🟢 LOW | "I am a human" text-align: right (physisch) | `text-align: end` |
| RTL-Pagination | 🟢 LOW | minds.ts Prev-Button margin-right: 8px | `margin-inline-end: 8px` |
| RTL-List | 🟢 LOW | web-layout.ts ul margin-left: 22px | `padding-inline-start: 22px` |
| A11Y-Skip | 🟡 MEDIUM | web-layout buildPage() fehlt Skip-to-Content | Hinzugefügt |
| A11Y-Label | 🟡 MEDIUM | Language-Selector fehlt aria-label | `aria-label="Language"` |
| AOM-1 | 🟢 LOW | Chat Spinner kein prefers-reduced-motion | `@media (prefers-reduced-motion: reduce)` |
| SEM-Label | 🟢 LOW | `<label>— or —</label>` ohne Form-Control | `<span>` |
| IMG-1 | 🟡 MEDIUM | Computer Screenshot fehlt alt-Attribut | `alt="Screenshot of computer command output"` |

#### Erkannte neue Muster
31. **Physische vs. Logische CSS-Eigenschaften**: Border-radius, text-align, margin-left/right bleiben physisch auch wenn border-inline-start/logische Eigenschaften bereits konvertiert wurden. Muster: Immer ALLE physischen Eigenschaften in einem Element prüfen, nicht nur die eine die gerade bearbeitet wird.
32. **Inline-Styles überschreiben Touch-Target-Klassen**: `.btn-sm` Klasse ist nutzlos wenn inline `font-size:0.72em;padding:3px 8px` die Klasse überschreibt. Muster: Touch-Target-Regeln (min-height: 44px) und proportionale Text-Größen immer in CSS-Klassen, nie inline.
33. **Service Worker Scope ist nicht automatisch Root**: SW-Datei unter `/static/sw.js` hat default Scope `/static/`. Für volle PWA-Abdeckung ist `Service-Worker-Allowed: /` Header erforderlich.

#### Verbleibende Funde (nicht in C2 behandelt, für spätere Zyklen)
- **A11Y-Prompt**: Admin nutzt `prompt()`/`alert()` für Passwort-Reset und Mind-Löschung — nicht barrierefrei, kein ARIA, kein Mobile-Styling. Deferriert (signifikanter UI-Refactor).

---

### Zyklus D (2nd pass) — Sicherheits-Audit  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron #234617)
- **Iterationen**: 3 (konvergiert)
- **Commits**: `c466158` (Iter 1), `30c81f5` (Iter 2) auf `main`
- **Tests**: 297/297 (8 Dateien, ~20s)

#### Iteration 1 — Deep Security Audit (10 Fixes, 8 Dateien)

| # | Schwere | Issue | Fix |
|---|---------|-------|-----|
| D2-1 | 🔴 HIGH | Kein CSRF-Schutz auf admin/user POST-Formularen | `verifySameOrigin()` Hook in admin-routes.ts + admin/routes.ts |
| D2-2 | 🔴 HIGH | `/tools/calc` ohne Auth & Rate-Limit (DoS via `new Function`) | 30 req/min/IP + 200-Char Cap |
| D2-3 | 🟡 MEDIUM | `/tools/time` & `/tools/random` ohne Rate-Limit | 60 req/min/IP |
| D2-4 | 🟡 MEDIUM | Mind Key im HTML/DOM auf Admin-Detailseite | `GET /admin/panel/minds/:id/reveal-key` Endpoint |
| D2-5 | 🟡 MEDIUM | Admin Passwort-Reset nutzt `prompt()` + Hidden Input | Inline-Formular mit sichtbarem Passwort-Feld |
| D2-6 | 🟢 LOW | Hardcoded Admin Email `michael@schaefer.zone` | `ADMIN_EMAIL` env var required |
| D2-7 | 🟢 LOW | Hardcoded SMTP From `noreply@schaefer.zone` | Fallback ohne Domain |

#### Iteration 2 — Security Hardening (6 Fixes, 6 Dateien)

| # | Schwere | Issue | Fix |
|---|---------|-------|-----|
| H-1 | 🔴 HIGH | XSS via `e.message` in `t()` Substitution | `escapeHtml(String(e.message))` |
| H-2 | 🔴 HIGH | XSS via `e.message` in innerHTML (API Explorer) | `escapeHtml(String(e.message))` |
| M-1 | 🟡 MEDIUM | `synapse_lang` Cookie fehlt `secure` Flag | `secure: process.env.NODE_ENV !== 'test'` |
| M-2 | 🟡 MEDIUM | Impersonation Cookie `secure` inkonsistent | Standardisiert zu `!== 'test'` |
| M-5 | 🟡 MEDIUM | API-Antworten lecken DB-Interna (Tabellen, Constraints) | Nur in Test-Umgebung voll; Prod: generisch |

#### Iteration 3 — Final Scan (konvergiert)
- Keine neuen HIGH/MEDIUM Funde.
- Beobachtet: H-3 (JWT Revokation), M-3 (Audit + Shared Mind), M-4 (storeMemory Race), L-2 (bcrypt rounds), L-3 (clearCookie flags) — alle LOW oder deferred.

#### Erkannte neue Muster
34. **CSRF-Schutz via Origin-Check statt Token**: Origin/Referer-Check ist browser-native und erfordert kein serverseitiges Token-Management. Geeignet für Cookie-basierte HTML-Formulare, nicht für API-Auth.
35. **Mind Key im DOM**: Selbst mit `escapeHtml()` verbleibt der vollständige Schlüssel im Seitenquelltext. On-Demand-Fetch via separatem Endpoint ist die einzige Lösung.
36. **`prompt()` für sensible Eingaben**: Passwörter über `prompt()` zu sammeln hinterlässt den Wert im DOM (hidden input). Inline-Formulare sind sicherer und barrierefreier.
37. **Fehlermeldungen in Produktions-APIs**: DB-Fehler (`e.message`) enthalten Tabellen-/Constraint-Namen, die Angreifern bei gezielten Angriffen helfen. Generische Meldungen in Prod.

---

## Erkannte Muster / Wiederkehrende Probleme
1. **i18n-Aktivität auf Remote**: Maintainer pusht regelmäßig i18n-Updates → Merge-Konflikte.
2. **Inline-Styles überschreiben globale CSS-Regeln**: Risiko bleibt bei neuen Features.
3. **Maintainer-Cron überschreibt Commits**: Cron-Jobs können Commits force-pushen.
4. **Parent-Next.js-Projekt hat eigenes `.git`**: Git-Arbeit MUSS mit `GIT_DIR=... GIT_WORK_TREE=...` erfolgen.
5. **CI umstrukturiert**: Nur ein manual-Job. Lokale Tests (`vitest`) sind der einzige Verify.
6. **Verschiedene PWA-Meta-Ausstattung**: Jede Route generiert HTML unabhängig — Meta-Tags pro Datei pflegen.
7. **parseText() Bug war latent**: `roleMatch[1]` statt Zeilen-Prefix.
8. **onsubmit XSS ist subtil**: `data-*` Attribute + `this.dataset.*` ist die einzige sichere Lösung.
9. **CHANGELOG-Disziplin**: Vor Zyklus D gab es keine CHANGELOG.md.
10. **Atomics.wait in Dead Code**: Sync `pollCommands` — entfernt in Zyklus E.
11. **Redundante Indizes**: UNIQUE Constraints erstellen automatisch Indizes — entfernt in Zyklus E.
12. **Fehlende LIMITs auf Lese-Queries**: Unbounded Reads bei wachsenden Minds.
13. **N+1 fsync-Muster in Bulk-Loops**: Multi-Write-Loops in Transaktion wrappen.
14. **Webhook Backpressure**: `pendingCalls` Array braucht Cap (5000).
15. **SQLite Default-PRAGMAs**: WAL-Perf-PRAGMAs explizit setzen.
16-23. **PG-Migration Muster** (Zyklus F): vitest forks Bug, PG Syntax-Falle, Error Codes, null vs undefined, ESM setupFiles, JSONB Double-Parse, Null-Bytes, Auth-Modell-Mix.
24. **Missing `await` on async function in object spread** (Zyklus A 2nd pass).
25. **Hardcoded "jetzt" in production JS** (Zyklus A 2nd pass).
26. **Auth-Z-Graph-Lücke bei JWT+mind_id** (Zyklus B 2nd pass).
27. **GET-Endpoints überspringen Validierung** (Zyklus B 2nd pass).
28. **Cron-Parser zu fehlfreundlich** (Zyklus B 2nd pass).
29. **Physische vs. Logische CSS-Eigenschaften** (Zyklus C 2nd pass).
30. **Inline-Styles überschreiben Touch-Target-Klassen** (Zyklus C 2nd pass).
31. **Service Worker Scope nicht automatisch Root** (Zyklus C 2nd pass).
32. **CSRF-Schutz via Origin-Check** (Zyklus D 2nd pass).
33. **Mind Key nicht im DOM speichern** (Zyklus D 2nd pass).
34. **`prompt()` für sensible Eingaben vermeiden** (Zyklus D 2nd pass).
35. **Fehlermeldungen in Produktions-APIs generisch halten** (Zyklus D 2nd pass).

## Hinweise für Folgezyklen
- Das lokale Testen erfordert `npx vitest run --config /home/z/my-project/synapse/vitest.config.ts --root /home/z/my-project/synapse`
- Dependencies: `npm install` vor `tsc`/`vitest`
- GitLab-Pipeline-API: `sha`-Filter braucht **volle** SHA (40 Zeichen)
- Tests: 297/297 (8 Dateien: admin=55, db=60, routes=48, security=23, computers=22, chat=15, edge-cases=47, memory-api=27)
- Remote-HEAD enthält i18n-Updates + Maintainer-Commits → Immer `git pull --rebase` erforderlich
- **WICHTIG**: Git-Arbeit immer mit `GIT_DIR=/home/z/my-project/synapse/.git GIT_WORK_TREE=/home/z/my-project/synapse`
- Parent-Projekt (`/home/z/my-project/`) hat eigenes `.git` — NICHT dort committen!

---

### Zyklus E (2nd pass) — Performance & Architektur  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 3 Iterationen)
- **Commits**: `7fd725b`, `abd07ce`, `c7f19f5` auf `main`

---

### Zyklus F (2nd pass) — Tests & Edge-Cases  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 2 Iterationen)
- **Commits**: `04f1da0`, `ddea28f` auf `main`

---

### Zyklus G (2nd pass) — Dokumentation & API-Konsistenz  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `69ffcec` auf `main`

---

### Zyklus A (3rd pass) — User-Journey: Onboarding  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `834e9e1` auf `main`

---

### Zyklus B (3rd pass) — User-Journey: Power-User  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `0b77321` auf `main`

---

### Zyklus C (3rd pass) — Mobile/PWA & Accessibility  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `1f5ea7c` auf `main`

---

### Zyklus D (3rd pass) — Sicherheits-Audit  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `895798a` auf `main`

---

### Zyklus E (3rd pass) — Performance & Architektur  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `63e1521` auf `main`

---

### Zyklus F (3rd pass) — Tests & Edge-Cases  ✅ ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron, 1 Iteration)
- **Commit**: `f956b63` auf `main`

---

### Zyklus G (3rd pass) — Dokumentation & API-Konsistenz  🔧 ITERATION 1 ABGESCHLOSSEN
- **Datum**: 2026-06-27 (Cron #234617, fortgesetzt)
- **Commit**: `ff89a54` auf `main`
- **Tests**: TypeScript kompiliert (PG nicht lokal verfügbar)

#### Iteration 1 — Deep Consistency Audit (7 Fixes, 4 Dateien)

| # | Schwere | Issue | Fix |
|---|---------|-------|-----|
| G3-1 | 🟡 MEDIUM | README verweist auf nicht-existierenden `/verify` Pfad | → `/user/verify` |
| G3-2 | 🟡 MEDIUM | Help HTML Cron-Beispiel `interval_sec` (existiert nicht) | → `schedule` |
| G3-3 | 🟡 MEDIUM | Help (HTML+text+JSON): Computer-Result `{output, exit_code?, error?}` | → `{ok: boolean, ...}` |
| G3-4 | 🟡 MEDIUM | OpenAPI `ComputerCommandResult` `required:['output']` | → `required:['ok']` + `additionalProperties` |
| G3-5 | 🟢 LOW | OpenAPI `Memory.confidence` irreführend `default:1.0` | Source-abhängige Defaults dokumentiert |
| G3-6 | 🟢 LOW | README fehlt `POST /logout` | Hinzugefügt |
| G3-7 | 🟢 LOW | Help fehlt `/status` (307→/health) | In HTML+text+JSON hinzugefügt |

#### Betroffene Dateien
- `README.md` — `/verify`→`/user/verify`, `POST /logout` hinzugefügt
- `src/routes/help.ts` — Cron-Beispiel, Computer-Result, `/status` in allen 3 Formaten
- `src/server.ts` — OpenAPI Computer-Register-Schema, ComputerCommandResult, Memory.confidence

---

## Nächster Zyklus
- **Zyklus A (4th pass) — User-Journey: Onboarding**

## Offene Arbeit / Resume-Stack
Keine — alle Tasks abgeschlossen.

## Deferrierte Items (für spätere Zyklen)
- **A11Y-Prompt**: Admin `prompt()`/`alert()` durch Inline-Formulare ersetzen
- **JWT Revokation** (H-3): `password_changed_at` Timestamp in JWT Payload einbetten
- **Shared Mind Audit Access** (M-3): `/memory/audit` Prüft auch `mind_shares` Tabelle
- **storeMemory Race Condition** (M-4): `INSERT ... ON CONFLICT (mind_id, key) DO UPDATE` statt SELECT→INSERT
- **bcrypt Rounds** (L-2): Von 10 auf 12 erhöhen
- **clearCookie secure/sameSite** (L-3): Flags beim Löschen hinzufügen
- **CSP**: Noch nicht implementiert (Inline-Styles/Scripts blockieren CSP)
