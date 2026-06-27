# Entwicklung

## Setup

Nach dem Klonen des Repositories
(`git clone https://gitlab.com/schaefer-services/synapse.git`) wird mit
`npm install` die komplette Dependency-Tree installiert, einschließlich
`devDependencies` wie `tsx`, `typescript`, `vitest` und
`@vitest/coverage-v8`. Anschließend wird die Datei `.env` aus der Vorlage
`.env.example` kopiert und mit lokalen Werten befüllt: Mindestens
`JWT_SECRET` (mit `openssl rand -base64 32` generieren) und `DATABASE_URL`
(auf einen lokalen PostgreSQL-Container zeigen lassen, z. B.
`postgresql://synapse:synapse@localhost:5432/synapse_dev`). Für das
Datenbankschema ist `npm run migrate:dev` auszuführen, das den
TypeScript-Quelltext der Migration direkt über `tsx` ausführt und ein
frisches Schema in der leeren Datenbank anlegt.

## NPM-Skripte

| Skript | Beschreibung |
|---|---|
| `npm run dev` | Startet den Server mit Hot-Reload via `tsx watch src/server.ts` |
| `npm run build` | Kompiliert TypeScript nach `dist/` (inkl. Migrationsskript) und kopiert das SQL-Schema |
| `npm start` | Startet den produktiven Server aus `dist/server.js` |
| `npm run migrate` | Führt die Migration aus `dist/scripts/migrate-to-postgres.js` aus |
| `npm run migrate:dev` | Führt die Migration direkt über TypeScript-Quelltext aus |
| `npm run migrate:check` | Prüft, ob die Datenbank leer ist (Exit-Code 0 = leer) |
| `npm test` | Führt die `vitest`-Suite einmalig aus |
| `npm run test:watch` | Startet `vitest` im Watch-Modus |
| `npm run test:coverage` | Erzeugt eine Coverage-Übersicht unter `coverage/` |

## Tests

Die Testsuite liegt unter `tests/` und umfasst Module für Admin, Chat,
Computers, Memory, Routes, Security, Edge-Cases und Coverage-Gaps. Die
Test-Initialisierung in `tests/setup.ts` legt eine eigene PostgreSQL-Test-DB
(`synapse_test`) an und migriert das Schema vor dem ersten Testlauf. Tests,
die keine Datenbank benötigen, verwenden den `sqlite-test-adapter` aus
`src/db/sqlite-test-adapter.ts`, der eine in-Memory-SQLite-Datenbank
bereitstellt und so schnelle Unit-Tests ohne externe Services erlaubt. Die
CI-Pipeline in `.gitlab-ci.yml` startet für jeden Testlauf einen frischen
PostgreSQL-15-Container im Job-Container und stellt so sicher, dass
parallele Läufe sich nicht gegenseitig stören.

Vor jedem Commit sollte lokal `npm run build && npm test` durchlaufen
werden, weil die CI identisch vorgeht und ein lokaler Durchlauf
schnelles Feedback gibt. Coverage-Ziele sind nicht strikt definiert, aber
die Pipeline bricht ab, wenn ein Test fehlschlägt oder TypeScript-Fehler
beim Build auftreten. Für neue Features ist ein begleitender Test
erwartet; für Bugfixes sollte mindestens ein Regression-Test hinzugefügt
werden, der den Fehler reproduziert, bevor er gefixt wird.

## Code-Struktur

Die Quelltexte sind nach Verantwortlichkeiten organisiert:

- `src/server.ts` – Entry-Point, Plugin-Registrierung, Header-Hooks
- `src/routes/` – Ein Fastify-Plugin pro Domäne (memory, chat, tasks etc.)
- `src/admin/` – Admin-Endpunkte und HTML-Panel-Generatoren
- `src/lib/` – Business-Logik (auth, config, embeddings, i18n, smtp)
- `src/db/` – Datenbank-Adapter (PostgreSQL und SQLite) sowie SQL-Schema
- `scripts/` – Migrations- und Testskripte, nicht Teil des Runtime-Builds
- `tests/` – Vitest-Test-Suite
- `public/` – Statische Assets (Icons, Manifest, Service-Worker)

Routen-Module sollten immer einen Default-Export zurückgeben, der als
Fastify-Plugin funktioniert (`export default async function (app, opts)`).
Validierung erfolgt über `zod`-Schemas, die an den `schema`-Body der
Fastify-Route gehängt werden; so bekommt man automatische 400-Antworten bei
ungültigen Request-Bodies und eine konsistente Fehlerstruktur.

## Migrationen

Datenbankmigrationen liegen als SQL-Dateien in `src/db/schema-postgres.sql`
und werden vom Skript `scripts/migrate-to-postgres.ts` angewendet. Das
Skript prüft zuerst mit `--check-empty`, ob die Datenbank bereits Daten
enthält, und bricht in diesem Fall ab, um ein versehentliches
Überschreiben zu verhindern. Bei Bedarf kann ein JSON-Dump aus einem
älteren SQLite-Stand (`recovery_dump.json`) importiert werden, der die
Erinnerungen, Minds und Benutzerkonten übernimmt. Für Schema-Änderungen im
laufenden Betrieb gibt es derzeit keinen automatisierten Migrations-Workflow
(kein Prisma-Kahn oder Flyway); stattdessen wird das Schema per Hand in der
SQL-Datei erweitert und ein neues Release deployed, das die Tabelle per
`CREATE TABLE IF NOT EXISTS` respektive `ALTER TABLE ... IF NOT EXISTS`
erweitert.

## Merge-Request-Workflow

Der Default-Branch `main` ist geschützt; direkte Pushes sind nicht erlaubt.
Beiträge werden als Merge Request aus einem Feature-Branch gestellt, der
regulär von `main` abzweigt. Die Pipeline muss vor dem Merge grün sein, und
zwar sowohl für den Feature-Branch als auch für den Merge-Result in `main`.
Squash-Merges sind empfohlen, um die Commit-Historie kompakt zu halten.
Vor dem Merge sollte der Code-Owner-Review durchgeführt werden; Reviewer
achten besonders auf Security-relevante Änderungen in `src/lib/auth.ts`,
Änderungen am Datenbankschema und neue externe Dependencies. Nach dem Merge
läuft die Pipeline automatisch auf `main` und deployed im Erfolgsfall
direkt in den Swarm.

## Debugging

Für das lokale Debugging reicht es, `npm run dev` laufen zu lassen und die
Logs im Terminal zu beobachten; Fastify schreibt strukturierte Logs im
JSON-Format, die über die `LOG_LEVEL`-Umgebungsvariable gesteuert werden
(`debug`, `info`, `warn`, `error`). Für das Debuggen von PostgreSQL-Queries
hilft das Setzen von `LOG_LEVEL=debug`, was auch die ausgeführten SQL-
Statements protokolliert. Bei Auth-Problemen lohnt sich ein Blick in den
`audit_log`-Tabelle, die jede schreibende Operation mit Actor und Timestamp
protokolliert. Für das Debuggen von Docker-Container-Starts kann der
`entrypoint.sh`-Schritt isoliert mit `docker run --rm -it
registry.gitlab.com/schaefer-services/synapse:latest /bin/sh` reproduziert
werden, was besonders bei Migration- oder Datenbank-Verbindungsproblemen
hilfreich ist.

## Code-Style

TypeScript ist im `strict`-Modus konfiguriert (`tsconfig.json`), und der
ESM-Modus ist verpflichtend (`"type": "module"` in `package.json`). Imports
verwenden die `.js`-Endung, obwohl die Quelltexte `.ts` sind, weil TypeScript
im ESM-Modus die Endung nicht umschreibt. Für asynchrone Routen-Handler ist
immer `async`/`await` zu verwenden, niemals rohe Promises mit `.then()`.
Fehler werden idealerweise über Fastify-`throw` mit HTTP-Statuscode
geworfen (`throw { statusCode: 400, message: 'invalid body' }`), damit der
globale Error-Handler eine konsistente JSON-Antwort erzeugt. Variablen-
Naming folgt camelCase für Variablen und Funktionen, PascalCase für Typen
und Interfaces, UPPER_SNAKE_CASE für Konstanten.
