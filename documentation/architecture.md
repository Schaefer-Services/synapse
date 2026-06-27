# Architektur

## Übersicht

Synapse ist als mehrschichtiger Fastify-Dienst konzipiert, der eine klare
Trennung zwischen Routing, Business-Logik und Persistenz einhält. Im Zentrum
steht die Idee, dass jeder LLM-Agent ein eigenes „Mind" besitzt, das über einen
64-Zeichen-Schlüssel adressiert wird. Der Schlüssel fungiert gleichzeitig als
Authentifizierung und als Mandanten-Trenner, sodass verschiedene LLMs
dieselbe Synapse-Instanz nutzen können, ohne jemals die Erinnerungen des
anderen zu sehen. Die Persistenzschicht ist seit Version 1.4.0 vollständig
auf PostgreSQL 17 migriert, nachdem vorher SQLite zum Einsatz kam.

## Schichten

### 1. Entry Layer (`src/server.ts`)

Der Entry Point asynchronisiert den Fastify-Server, registriert Plugins
(`@fastify/cookie`, `formbody`, `multipart`, `static`, `rate-limit`) und
mountet alle Routen-Module. Sicherheitsrelevante Header wie `Referrer-Policy`,
`X-Content-Type-Options`, `X-Frame-Options` und `Permissions-Policy` werden
global in einem `onSend`-Hook gesetzt, ohne die LLM-API zu blockieren.
Diagnose-Logs beim Startup protokollieren die aufgelösten `HOST`- und
`PORT`-Werte, damit Fehlkonfigurationen in Docker-Umgebungen früh sichtbar
werden.

### 2. Routing Layer (`src/routes/`)

Jede Domäne hat ihr eigenes Routen-Modul, das einen Fastify-Plugin-Export
bereitstellt: `root.ts` (Startseite, `/help`, `/endpoints`, `/openapi.json`),
`memory.ts` (Memory-CRUD, Search, Stats, Diff, Sync), `chat.ts` (Chat-Verlauf
und -Import), `tasks.ts`, `scripts.ts`, `computers.ts`, `webhooks.ts`,
`push.ts`, `import.ts`, `sharing.ts`, `visualization.ts`, `compact.ts`,
`auth.ts`, `user.ts` und `i18n/*.ts` (19 Sprachen). Die Admin-Oberfläche liegt
parallel unter `src/admin/` und teilt sich in `routes.ts` (CRUD-Endpunkte) und
`admin-routes.ts` (HTML-Panel-Generierung in `src/admin/panel/`).

### 3. Business Layer (`src/lib/`)

In `src/lib/auth.ts` sind alle Authentifizierungs- und
Rate-Limit-Hilfsfunktionen zusammengefasst: JWT-Ausstellung,
Mind-Key-Validierung, Password-Reset-Flow und Idempotency-Key-Tracking.
`src/lib/embeddings.ts` enthält optionale Vektor-Embedding-Logik,
`src/lib/smtp.ts` kapselt den Nodemailer-Transport,
`src/lib/i18n.ts` ist die Spracherkennung anhand des `Accept-Language`-Headers
und `src/lib/config.ts` definiert geteilte Konstanten wie die Session-TTL
(Standard 30 Tage, über `SESSION_TTL_SECONDS` konfigurierbar).

### 4. Persistenz Layer (`src/db/`)

`src/db/index.ts` (~80 kB) ist das Repository-Modul, das alle
SQL-Abfragen kapselt. Es unterstützt zwei Adapter: PostgreSQL 17 (über den
`pg`-Pool, produktiv) und SQLite (über `better-sqlite3`, in Tests). Das
PostgreSQL-Schema liegt in `src/db/schema-postgres.sql` und definiert Tabellen
für `users`, `minds`, `memories`, `chat_messages`, `tasks`, `scripts`,
`webhooks`, `audit_log`, `cron_webhooks`, `computer_actions` und
`push_subscriptions`. Volltextsuche wird über `tsvector`-Spalten und
`websearch_to_tsquery` realisiert, was phrase queries, boolesche Operatoren
und Ranking unterstützt.

### 5. Auxiliary Services

Im gleichen Docker-Netzwerk wie Synapse laufen drei Hilfsdienste, die über
synapse-interne Endpunkte angesprochen werden: `ssh-proxy` (Port 12900)
führt SSH-Kommandos aus, die von `src/routes/computers.ts` getriggert werden;
`browser-proxy` (Port 13000) steuert einen headless Chrome via CDP, der als
`chrome-shell`-Container (chromedp/headless-shell) läuft. Diese Trennung
erlaubt es, die Hilfsdienste unabhängig zu skalieren und im Bedarfsfall
komplett abzuschalten, ohne dass Synapse selbst ausfällt.

## Trust-Modell

Jede Erinnerung trägt drei Metadaten: `source` (`user|tool|system|agent`),
`confidence` (Float 0,0–1,0) und `verified_at` (Timestamp oder null). Beim
Speichern wird die Confidence aus der Quelle abgeleitet, falls nicht explizit
mitgegeben. Eine menschliche Verifikation via `/memory/:id/verify` hebt die
Confidence auf 1,0 und setzt `verified_at`. Der `/memory/recall`-Endpunkt
gibt Erinnerungen in einem LLM-freundlichen Prompt-Textformat zurück, in dem
verifizierte mit `✓` und niedrigvertrauenswürdige mit `~` markiert werden.
Dieser Trust-Indikator ist das zentrale Werkzeug, um Halluzinationen in
Agent-Loops vorzubeugen.

## Mehrmandantenfähigkeit

Jeder Benutzer kann beliebig viele Minds anlegen, aber jeder Mind ist
strikt isoliert: Queries filtern immer nach `mind_id`, die aus dem Mind Key
abgeleitet wird. Die Admin-Oberfläche erlaubt es, übergreifende Statistiken
abzurufen, aber niemals, Erinnerungen zwischen Minds zu verschieben. Für
Backups und Migrationen gibt es `/admin/export` und `/admin/import`, die
als JSON-Dump arbeiten und mind-key-verschlüsselt sind. Audit-Logs
(`audit_log`-Tabelle) protokollieren jede schreibende Operation mit Actor
(Benutzer-ID oder Mind Key), Action, Target und Timestamp.

## Sicherheit

Die Authentifizierung läuft auf zwei Schienen: Benutzer-Auth via JWT
(Ausstellung in `/login`, Verifikation in `src/lib/auth.ts`), und Mind-Auth
via Bearer-Token, der gegen die `minds`-Tabelle geprüft wird.
Rate-Limiting ist pro Endpunkt-Gruppe konfiguriert, insbesondere für
`/login`, `/register` und die Memory-Endpunkte, um Brute-Force zu
verhindern. Passwörter werden mit bcrypt (10 Rounds) gehasht, die
JWT-Signierung nutzt `HS256` mit dem `JWT_SECRET`. Optional kann die
SMTP-Konfiguration für Passwort-Reset-Mails aktiviert werden, die dann über
einen zustandsbehafteten Token-Flow ablaufen.

## Erweiterbarkeit

Neue Routen werden als eigenes Modul unter `src/routes/` angelegt, das einen
Fastify-Plugin-Export bereitstellt und in `src/server.ts` registriert wird.
Schemas werden mit `zod` definiert und können sowohl für Validierung als auch
für die OpenAPI-Generierung genutzt werden. Neue Memory-Kategorien
(erweiterbar über den `category`-Wert beim Speichern) benötigen keine
Schema-Änderung, weil `category` als `TEXT` ohne `CHECK`-Constraint
gespeichert wird. Für neue Hilfsdienste kann das Docker-Compose-File um
weitere Services ergänzt werden; synapse spricht diese dann über interne
HTTP-Aufrufe an, ohne dass sich die öffentliche API ändert.
