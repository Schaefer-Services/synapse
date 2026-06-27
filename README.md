# 🧠 Synapse – Persistente Gedächtnis-API für KI-Agenten

Never forget again. Synapse verbindet deine KI-Sessions wie Synapsen die Neuronen
verbinden und schafft eine durchgehende Erinnerung über Unterhaltungs- und
Modellgrenzen hinweg. Jeder LLM-Agent erhält sein eigenes „Mind" mit einem
eindeutigen Schlüssel und kann Fakten, Präferenzen und Projektkontexte so
ablegen, dass sie in der nächsten Session wieder abrufbar sind. Die API ist
bewusst schlank gehalten, damit sich ChatGPT, Claude, Super Z oder jeder andere
Agent innerhalb weniger Sekunden integrieren lassen.

## Übersicht

Synapse ist ein in Node.js 22 und TypeScript geschriebener Fastify-Server, der
eine mehrmandantenfähige Gedächtnis-API auf PostgreSQL-Basis bereitstellt. Jede
Kunde:in kann beliebig viele „Minds" anlegen und pro Mind einen 64 Zeichen
langen Key vergeben, der als alleiniges Authentifizierungsmerkmal gegenüber dem
LLM dient. Neben dem simplen Store-/Recall-/Search-Workflow unterstützt die API
Kategorien, Tags, Prioritäten, Vertrauenswerte (`source`, `confidence`,
`verification`), Volltextsuche, inkrementelle Syncs, Webhooks, Cron-Skripte,
Computer-Fernsteuerung sowie eine vollständige Admin-Oberfläche. Die aktuelle
Version (`1.5.2`) läuft produktiv unter `https://synapse.schaefer.zone` und wird
via Docker Swarm ausgerollt.

## Features

- **Mehrmandantenfähige Minds** – beliebig viele isolierte Gedächtnisse pro
  Benutzerkonto, jeder Mind bekommt einen eigenen 64-Zeichen-Key.
- **Kategorisiertes Memory** – Acht Standardkategorien (`identity`,
  `preference`, `fact`, `project`, `skill`, `mistake`, `context`, `note`)
  plus beliebige eigene.
- **Trust-Modell** – jede Erinnerung trägt `source` (`user|tool|system|agent`)
  und `confidence` (0,0–1,0); die Mensch-UI kann Erinnerungen verifizieren und
  damit auf Confidence 1,0 anheben.
- **Volltextsuche** – PostgreSQL `tsvector` mit `websearch_to_tsquery` für
  phrase queries, boolesche Operatoren und Ranking.
- **Idempotenz** – `POST /memory` akzeptiert einen `Idempotency-Key`-Header,
  damit Retries keine Duplikate erzeugen.
- **Inkrementelle Syncs** – `/memory/diff?since=ISO8601` liefert nur Änderungen
  seit einem Zeitpunkt.
- **Web-Push** – Erinnerungen können Push-Benachrichtigungen an registrierte
  Endpoints auslösen (VAPID-konform).
- **Scheduler & Scripts** – pro Mind lassen sich Cron-Skripte hinterlegen, die
  serverseitig ausgeführt werden.
- **Computer-Steuerung** – Endpunkte zum Auslösen von SSH-, Browser- und
  Skript-Aktionen aus der Gedächtnis-Sicht.
- **Mehrsprachige UI** – 20 Sprachen (ar, de, en, es, fr, hi, id, it, ja, ko,
  nl, pl, pt, ru, sv, th, tr, uk, vi, zh) inklusive Apple-TV-Variante.
- **Admin-Panel** – vollständige Verwaltungsoberfläche für Benutzer, Minds,
  Memories, Tasks, Webhooks und Audit-Cron-Webhooks.
- **OpenAPI 3.0** – unter `/openapi.json` maschinenlesbar, unter `/endpoints`
  als kompaktes JSON und unter `/help` als menschenlesbares HTML.

## Architektur

```text
┌──────────────┐    Mind Key    ┌─────────────────────────────────┐
│  LLM-Agent   │ ─────────────▶ │  Fastify (Node 22 + TypeScript) │
│  (ChatGPT,   │                │  Port 12800                     │
│   Claude,    │                │  ┌────────────────────────────┐  │
│   Super Z)   │ ◀───────────── │  │ Routes: memory, chat,      │  │
└──────────────┘    JSON        │  │ tasks, scripts, computers, │  │
                                 │  │ webhooks, push, admin      │  │
┌──────────────┐    JWT         │  └────────────────────────────┘  │
│   Mensch     │ ─────────────▶ │                ▲                  │
│  (Browser)   │                │  ┌────────────────────────────┐  │
└──────────────┘                │  │ PostgreSQL 17              │  │
                                 │  │ (tsvector FTS, JSONB, RLS) │  │
                                 │  └────────────────────────────┘  │
                                 └─────────────────────────────────┘
                                            │
                            ┌───────────────┼───────────────┐
                            ▼               ▼               ▼
                       smtp (nodemailer) web-push      SSH/Browser
                       (passwort-reset)   (VAPID)      proxies
```

Der Fastify-Server lädt alle Module asynchron in `src/server.ts` und registriert
die Plugins `@fastify/cookie`, `@fastify/formbody`, `@fastify/multipart`,
`@fastify/static` und `@fastify/rate-limit`. Sicherheitsrelevante Header
(`Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options`,
`Permissions-Policy`) werden an jedem Response gesetzt, ohne den
LLM-Workflow zu blockieren. Die Datenbankanbindung erfolgt über den
`pg`-Pool in `src/db/index.ts`, der sowohl PostgreSQL 17 als auch – für
Tests – SQLite (via `better-sqlite3`) unterstützt. Im gleichen Netzwerk laufen
zusätzlich ein `ssh-proxy` (Port 12900), ein `chrome-shell`-Headless-Browser
und ein `browser-proxy` (Port 13000), über die Computer-Aktionen ausgeführt
werden.

## Installation

### Voraussetzungen

- Node.js 22 (entwickelt und getestet mit dem `node:20-bookworm`-Image, läuft
  auch nativ unter Node 22)
- PostgreSQL 17 (ältere Versionen ab 14 funktionieren, sind aber ungetestet)
- Docker 24+ und Docker Compose v2 (für Container-Setup)
- Optional: SMTP-Server für Passwort-Reset-Mails, VAPID-Keys für Web-Push

### Self-Host mit Docker

```bash
git clone https://gitlab.com/schaefer-services/synapse.git
cd synapse
cp .env.example .env
# Werte anpassen, mindestens:
#   JWT_SECRET=$(openssl rand -base64 32)
#   POSTGRES_PASSWORD=$(openssl rand -hex 24)
#   DATABASE_URL=postgresql://synapse:${POSTGRES_PASSWORD}@postgres:5432/synapse
docker compose up -d
```

Die mitgelieferte `docker-compose.yml` startet automatisch PostgreSQL 17-alpine,
legt das Volume unter `/mnt/rackstationms/cluster/postgres` an und bindet den
Synapse-Container an `127.0.0.1:12800`. Vor dem ersten Start muss zwingend die
`CHANGE_ME`-Passwortplatzhalter in `.env` ersetzt werden, weil sonst der
Postgres-Container das Cluster mit einem leeren Passwort initialisiert. Für
Produktion wird empfohlen, einen nginx-Reverse-Proxy mit TLS vorschalten und
ausschließlich `/health`, `/memory*`, `/chat*`, `/tasks*`, `/scripts*`,
`/computers*`, `/webhooks*`, `/push*` sowie die menschenlesbaren Seiten
freizugeben.

### Entwicklung ohne Docker

```bash
git clone https://gitlab.com/schaefer-services/synapse.git
cd synapse
npm install            # installiert inkl. devDependencies (tsx, vitest, tsc)
cp .env.example .env   # DATABASE_URL auf lokalen Postgres zeigen lassen
npm run migrate:dev    # legt Schema in der leeren PostgreSQL-DB an
npm run dev            # tsx watch src/server.ts → Hot-Reload auf :12800
```

Für den Testlauf reicht ein lokaler PostgreSQL-Container
(`docker run -e POSTGRES_PASSWORD=synapse -p 5432:5432 postgres:17-alpine`),
die Tests legen ihre eigene Datenbank `synapse_test` automatisch an. Die
`vitest`-Konfiguration trennt `test:node` (mit echtem Postgres) von den reinen
Unit-Tests, sodass Coverage-Läufe ohne DB-Service funktionieren.

## Verwendung

### Schnellstart für LLMs

```bash
# 1. RECALL – alle Erinnerungen zum Session-Beginn laden
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     https://synapse.schaefer.zone/memory/recall

# 2. STORE – etwas Neues speichern
curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \
     -H "Content-Type: application/json" \
     -d '{"category":"fact","key":"user_name","content":"Michael","priority":"critical","source":"user"}' \
     https://synapse.schaefer.zone/memory

# 3. SEARCH – gezielt suchen
curl -H "Authorization: Bearer YOUR_MIND_KEY" \
     "https://synapse.schaefer.zone/memory/search?q=insolvenz"
```

### Wichtige Endpunkte

| Methode | Pfad | Auth | Beschreibung |
|---|---|---|---|
| `GET`  | `/`                | –         | Selbstbeschreibung für LLMs |
| `GET`  | `/health`          | –         | Liveness + globale Statistiken |
| `GET`  | `/endpoints`       | –         | Maschinenlesbare Endpoint-Liste |
| `GET`  | `/openapi.json`    | –         | OpenAPI 3.0-Spezifikation |
| `POST` | `/register`        | –         | Benutzerkonto anlegen → JWT |
| `POST` | `/login`           | –         | Login → JWT + Session-Cookie |
| `POST` | `/minds`           | JWT       | Mind anlegen → Mind Key |
| `GET`  | `/minds`           | JWT       | Minds auflisten |
| `GET`  | `/memory`          | Mind Key  | Erinnerungen filtern (`?category=`, `?tag=`, `?limit=`, `?offset=`) |
| `GET`  | `/memory/recall`   | Mind Key or JWT  | LLM-Prompt-Text mit Trust-Indikatoren |
| `GET`  | `/memory/search?q=`| Mind Key  | Volltextsuche (Postgres `websearch_to_tsquery`) |
| `GET`  | `/memory/stats`    | Mind Key  | Statistiken (verifiziert/agent/system) |
| `GET`  | `/memory/unverified` | Mind Key | Zur Verifikation ausstehend |
| `POST` | `/memory`          | Mind Key  | Speichern/updaten (mit `Idempotency-Key`) |
| `POST` | `/memory/sync`     | Mind Key  | Bulk-Sync mehrerer Memories |
| `PUT`  | `/memory/:id`      | Mind Key  | Einzelne Erinnerung aktualisieren |
| `DELETE` | `/memory/:id`    | Mind Key  | Einzelne Erinnerung löschen |
| `POST` | `/memory/:id/verify` | JWT     | Mensch verifiziert → confidence 1,0 |
| `GET`  | `/memory/diff?since=` | Mind Key | Inkrementelle Syncs |
| `GET`  | `/memory/by-tag?tag=` | Mind Key | Tag-Filter |

Die vollständige Liste (100+ Endpunkte inkl. Chat, Tasks, Cron, Webhooks,
Computers, Import/Export, Admin) ist live unter
[`/endpoints`](https://synapse.schaefer.zone/endpoints) (JSON) bzw. unter
[`/help`](https://synapse.schaefer.zone/help) (HTML) abrufbar. Die OpenAPI-3.0-
Spezifikation unter `/openapi.json` kann direkt in Swagger UI oder Postman
importiert werden.

### Trust-Modell

Jede Erinnerung trägt ein `source`-Feld, das bestimmt, wie viel Vertrauen sie
verdient. Quellen `user` und `system` starten mit Confidence 1,0, Quelle `tool`
mit 0,9 und Quelle `agent` (Default) mit 0,5. Über die Mensch-UI unter
`/user/verify` lassen sich Erinnerungen verifizieren, was die Confidence auf 1,0
anhebt und sie mit `✓` markiert. In `/memory/recall`-Antworten wird
niedrigvertrauenswürdigen Erinnerungen ein `~`-Marker vorangestellt, damit das
LLM sie nur mit Vorsicht weiterverwendet.

## CI/CD

Die Pipeline nutzt die Templates aus `schaeferms/ci-templates` und besteht aus
den Stages `lint`, `test`, `build` und `deploy`. Lint läuft über die 13
Dateitypen aus `templates/lint.yml` (YAML, JSON, Markdown, Shell, TypeScript
etc.). Der `test:node`-Job bringt einen eigenen PostgreSQL-15-Server im Job-
Container mit (`apt-get install postgresql-15`, `initdb` nach `/tmp/pgdata`,
`pg_ctl start`) und legt die Testdatenbank `synapse_test` selbst an, sodass
parallele Läufe sich nicht ins Gehege kommen. Coverage wird über
`@vitest/coverage-v8` erfasst und als Pipeline-Metrik exportiert.

Der `build:docker`-Job baut das Multi-Arch-Image (`linux/amd64` + `linux/arm64`
via buildx+QEMU) und pusht es als `registry.gitlab.com/schaefer-services/synapse`
mit den Tags `latest` und `$CI_COMMIT_SHORT_SHA`. Der `deploy:swarm`-Job
verwendet das Template `templates/deploy-swarm.yml`, das per SSH
`docker service update --detach` auf dem Swarm-Manager ausführt, anschließend
bis zu 120 Sekunden lang `DEPLOY_HEALTH_URL` pollt und streng durch
`timeout 180` abgesichert ist. Die Service-Variablen sind:
`DEPLOY_SERVICE_NAME=schaefer_memory-api`, `DEPLOY_HEALTH_URL=http://localhost:12800/health`,
`DEPLOY_WAIT_SECONDS=60`. Wöchentliche Pipelines (Montag 09:00 UTC) fangen
Dependency-Breakage früh ab.

## Deployment

Das Produktivsystem läuft auf dem Docker-Swarm auf VPS2
(`vps2.schaefer.zone`). Der Service `schaefer_memory-api` wird aus dem
GitLab-Container-Registry-Image deployed; die Persistenz erfolgt über das
NFS-Mount `/mnt/rackstationms/cluster/memory-api` (Synology RackStation, 51 TB)
für Datei-Uploads und über das PostgreSQL-Volume
`/mnt/rackstationms/cluster/postgres` für die relationale Datenbank. Der
`entrypoint.sh`-Container-Pull-Mechanismus zieht bei jedem Start den
`origin/main` und rebuildet intern, falls `src/`, `scripts/`, `tsconfig.json`
oder `package.json` sich geändert haben – das erlaubt Hotfix-Deployments ohne
neues Docker-Image, sollte aber nur in Notfällen genutzt werden.

Für ein neues Produktivdeployment müssen folgende Schritte ausgeführt werden:
(1) `.env` mit starkem `JWT_SECRET` und `POSTGRES_PASSWORD` befüllen,
(2) PostgreSQL-Volume initialisieren lassen,
(3) optional `recovery_dump.json` unter `/app/data/` ablegen, damit der
Migrationsskript beim ersten Start Daten aus einem älteren SQLite-Dump
importiert,
(4) `docker service create --name schaefer_memory-api --network synapse-net
-p 12800:12800 ...` bzw. den Stack-File anwenden,
(5) Reverse-Proxy (nginx) mit Let's Encrypt-Zertifikat für die Domain
vorschalten und Health-Check auf `/health` konfigurieren.

## Entwicklung

Nach dem Klonen `npm install` ausführen, dann stehen folgende Skripte zur
Verfügung: `npm run dev` startet den Server mit Hot-Reload via `tsx watch`,
`npm run build` erzeugt `dist/` mit dem Hauptserver und dem
Migrationsskript, `npm test` führt die `vitest`-Suite aus, `npm run test:watch`
startet die Tests im Watch-Modus und `npm run test:coverage` erzeugt eine
Coverage-Übersicht unter `coverage/`. Für die Datenbankmigration gibt es
`npm run migrate` (baut auf `dist/` auf) bzw. `npm run migrate:dev` (läuft
direkt über `tsx` auf dem TypeScript-Quelltext).

Tests, die Datenbankzugriff benötigen, verwenden die SQLite-Testadapter aus
`src/db/sqlite-test-adapter.ts`, sodass die meisten Unit-Tests ohne externen
PostgreSQL-Service laufen. Integrationstests (in `tests/setup.ts`)
initialisieren eine echte PostgreSQL-Datenbank und führen die Schema-Migration
aus `src/db/schema-postgres.sql` aus. Vor jedem Commit sollte `npm run build &&
npm test` lokal durchlaufen werden, weil die CI identisch vorgeht. Beiträge
werden als Merge Request nach `main` gestellt; der Default-Branch ist
`protected`, direkte Pushes sind nicht erlaubt.

## Tech Stack

- **Runtime**: Node.js 22 (ESM, TypeScript 5.6)
- **Web-Framework**: Fastify 5 (`@fastify/cookie`, `formbody`, `multipart`,
  `static`, `rate-limit`)
- **Datenbank**: PostgreSQL 17 mit `tsvector`-Volltextsuche, `pg`-Treiber
- **Auth**: JWT via `jsonwebtoken`, bcrypt-Hashes via `bcryptjs`
- **Mail**: `nodemailer` für Passwort-Reset
- **Push**: `web-push` (VAPID) für Browser-Benachrichtigungen
- **Validierung**: `zod` für alle Request-Schemas
- **Build**: `tsc` mit `tsconfig.json` und `tsconfig.scripts.json`
- **Test**: `vitest` 2.x mit `@vitest/coverage-v8`
- **Container**: Docker (`node:20-bookworm`), Docker Compose v2

## Lizenz

Privatprojekt von Michael Schäfer. Siehe `LICENSE` für Details. Beiträge und
Merge Requests sind willkommen, solange sie die bestehende Architektur und die
Trust-Modell-Semantik respektieren.


## Dokumentation

Tiefere Einblicke liefert die `documentation/`-Sammlung im Repository. Die
Dokumentation ist in drei Module unterteilt, die unterschiedliche Leser:innen
ansprechen: `architecture.md` beschreibt die Schichten, das Trust-Modell und
die Mehrmandantenfähigkeit auf konzeptioneller Ebene; `deployment.md`
behandelt die Produktivumgebung, das lokale Setup mit Docker Compose und die
Erstinitialisierung inklusive Recovery-Dump; `development.md` richtet sich an
Beitragende und erklärt das Repository-Layout, die NPM-Skripte, die
Testsuite und den Merge-Request-Workflow. Ergänzend gibt es unter `docs/`
eine umfangreiche Content-Sammlung (Getting-Started-Guides, API-Reference,
Konzepte, FAQs, MCP-Integrationen und LLM-Cookbook-Rezepte), die in der
externen Doku-Seite gerendert wird.

| Datei | Inhalt |
|---|---|
| `documentation/architecture.md` | Schichten, Trust-Modell, Multi-Tenancy |
| `documentation/deployment.md` | Produktivsetup, CI/CD, Erstinitalisierung, Rollback |
| `documentation/development.md` | Setup, NPM-Skripte, Tests, Code-Struktur, Migrationen |
| `docs/content/` | Markdown-Content für externe Doku-Seite (Nextra-basiert) |
| `synapse-progress.md` | Laufendes Changelog mit Meilensteinen und Releases |

## FAQ

**Wie bekomme ich einen Mind Key?** Nach der Registrierung unter `/register`
und dem Login unter `/login` lässt sich über `POST /minds` ein Mind anlegen;
die Antwort enthält den 64-Zeichen-Key, der künftig als
`Authorization: Bearer <key>` mitgeschickt wird. **Was passiert bei
Datenverlust?** Aus dem NFS-Volume der RackStation können
PostgreSQL-Basebackups recovered werden; zusätzlich akzeptiert der
`entrypoint.sh` eine `recovery_dump.json` unter `/app/data/`, die beim
Erststart automatisch importiert wird. **Kann ich mehrere LLMs an einen Mind
hängen?** Ja, das ist der Regelfall; der Mind Key teilt sich dann einfach
zwischen Agenten, und das Trust-Modell sorgt über das `source`-Feld dafür,
dass tool-generierte Erinnerungen nicht mit user-bestätigten verwechselt
werden. **Läuft Synapse auf ARM?** Ja, der `build:docker`-Job baut explizit
`linux/amd64` und `linux/arm64` via QEMU-Emulation; getestet wird auf einem
Apple-Silicon-Host und einem AMD64-VPS.

## Roadmap

Die weitere Entwicklung konzentriert sich auf vier Stränge: (1) Ausbau der
semantischen Suche über Embedding-Vektoren, sodass `/memory/search` neben
der lexikalischen FTS5-Suche auch cosine-Similarity über pgvector
zurückliefern kann; (2) Erweiterung des Admin-Panels um Rollen und
granulare Berechtigungen, damit mehrere Operator:innen unterschiedliche
Minds verwalten können, ohne volle Admin-Rechte zu besitzen; (3)鞥
Stabilisierung der MCP-Integration, die aktuell schon Claude Desktop,
Cursor, Continue und Claude Code unterstützt, aber noch keine
Streaming-Responses liefert; (4) Ausbau der Webhook-Automation mit
bedingten Trigger-Patterns, sodass Erinnerungen nur dann gefeuert werden,
wenn bestimmte Category-Tag-Kombinationen erfüllt sind. Konkrete Releases
werden in `CHANGELOG.md` und `synapse-progress.md` nachverfolgt.
