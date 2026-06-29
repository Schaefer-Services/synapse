# Deployment

## Produktivumgebung

Synapse läuft produktiv als Docker-Swarm-Service auf VPS2
(`vps2.schaefer.zone`) und ist öffentlich unter
`https://synapse.schaefer.zone` erreichbar. Der Swarm-Service trägt den
Namen `schaefer_memory-api` und wird aus dem GitLab-Container-Registry-Image
`registry.gitlab.com/schaefer-services/synapse:latest` deployed. Vor dem
Service steht ein nginx-Reverse-Proxy mit Let's-Encrypt-Zertifikat, der
HTTP-Anfragen automatisch auf HTTPS umleitet und Anfragen an `/health` ohne
Authentifizierung durchlässt, damit der Swarm-Healthcheck funktioniert. Die
Persistenz erfolgt über zwei NFS-Mounts der Synology RackStation:
`/mnt/rackstationms/cluster/memory-api` für Datei-Uploads und
`/mnt/rackstationms/cluster/postgres` für die relationale Datenbank.

## Voraussetzungen

Vor einem Deployment müssen folgende Voraussetzungen erfüllt sein:
(1) ein Docker-Swarm-Manager ist erreichbar und der deployende User hat
SSH- und Docker-Zugriff,
(2) das NFS-Volume für PostgreSQL ist gemountet und hat mindestens 10 GB
freien Speicher,
(3) die GitLab-Pipeline hat erfolgreich gebaut und das Image mit beiden
Tags (`latest` und `$CI_COMMIT_SHORT_SHA`) in die Container-Registry gepusht,
(4) Secrets (JWT_SECRET, POSTGRES_PASSWORD) sind als Docker-Secrets oder
Umgebungsvariablen im Swarm hinterlegt.

## CI/CD-Pipeline

Die `.gitlab-ci.yml`-Pipeline nutzt die Templates aus `schaeferms/ci-templates`
und durchläuft die Stages `lint`, `test`, `build` und `deploy`. Lint prüft
alle 13 Dateitypen (YAML, JSON, Markdown, Shell, TypeScript etc.) über
`templates/lint.yml`. Der `test:node`-Job verwendet das Image `node:20-bookworm`
und bringt einen eigenen PostgreSQL-15-Server im Job-Container mit: In
`before_script` werden `postgresql-15` und `postgresql-client-15` installiert,
ein frisches Datenverzeichnis unter `/tmp/pgdata` initialisiert
(`initdb --auth=trust --username=synapse`), `fsync=off` für Testgeschwindigkeit
konfiguriert und der Server auf `127.0.0.1:5432` gestartet. Die Testdatenbank
`synapse_test` wird vom Job explizit angelegt, und der User `synapse` bekommt
`CREATEDB`-Rechte, falls `tests/setup.ts` selbstständig eine DB anlegen möchte.

Der `build:docker`-Job baut das Image mit `docker buildx` und `linux/amd64`
sowie `linux/arm64` via QEMU-Emulation und pusht es als OCI-Image-Index in die
GitLab-Container-Registry. Der `deploy:swarm`-Job verwendet das Template
`templates/deploy-swarm.yml`, das über `ssh -n` (um SSH-Stdin-Hangs zu
vermeiden) den Befehl `docker service update --detach schaefer_memory-api`
auf dem Swarm-Manager ausführt. Anschließend wird bis zu 120 Sekunden lang
die Health-URL `http://localhost:12800/health` gepollt, ein harter
`timeout 180` deckt alle Edge-Cases ab. Die Variablen sind in
`.gitlab-ci.yml` gesetzt: `DEPLOY_SERVICE_NAME=schaefer_memory-api`,
`DEPLOY_HEALTH_URL=http://localhost:12800/health`,
`DEPLOY_WAIT_SECONDS=60`.

## Docker-Compose-Lokalsetup

Für die lokale Entwicklung oder einen Selbst-Host reicht die mitgelieferte
`docker-compose.yml`. Sie startet vier Services: `memory-api` (Port 12800),
`postgres` (PostgreSQL 17-alpine, internes Netzwerk), `ssh-proxy` (Port 12900)
und `browser-proxy` (Port 13000, mit `chrome-shell` als CDP-Backend). Alle
Services sind über das interne Docker-Netzwerk `synapse-net` verbunden,
nach außen sind nur die drei genannten Ports an `127.0.0.1` gebunden. Vor dem
Start müssen die Platzhalter `CHANGE_ME` in `.env` (insbesondere
`JWT_SECRET` und `POSTGRES_PASSWORD`) ersetzt werden; sonst startet der
Postgres-Container mit einem leeren Passwort, was in Produktion nicht
akzeptabel ist.

## Erstinitalisierung

Beim ersten Start eines neuen Synapse-Containers läuft der
`entrypoint.sh`-Mechanismus automatisch durch folgende Schritte:
(1) `git fetch origin` und `git reset --hard origin/main`, falls der
lokal gebündelte Code veraltet ist,
(2) Warten auf PostgreSQL-Erreichbarkeit (Polling über einen `pg`-Probe,
maximal `POSTGRES_WAIT_TIMEOUT` Sekunden, Standard 60),
(3) Prüfen, ob die Datenbank leer ist (`migrate-to-postgres.js --check-empty`),
(4) Wenn leer: Schema aus `src/db/schema-postgres.sql` anlegen und optional
den Dump aus `/app/data/recovery_dump.json` importieren,
(5) Starten des Fastify-Servers via `exec node dist/server.js`.

Bei nachfolgenden Starts wird Schritt 4 übersprungen, weil die Datenbank
bereits Daten enthält. Hotfix-Deployments ohne neues Docker-Image sind
möglich, weil der Entrypoint den Quelltext aus Git zieht und
TypeScript-Änderungen intern neu baut – diese Vorgehensweise sollte aber nur
in Notfällen genutzt werden, weil sie die Reproduzierbarkeit des Builds
verringert.

## Rollback

Ein Rollback auf eine frühere Version erfolgt über den Image-Tag
`$CI_COMMIT_SHORT_SHA` des gewünschten Commits. In der Swarm-Umgebung wird
der Service mit dem konkreten Tag aktualisiert
(`docker service update --image registry.gitlab.com/schaefer-services/synapse:abc1234 schaefer_memory-api`),
was die Swarm-Orchestrierung als Rolling-Update durchführt. Für das
Datenbank-Rollback muss das PostgreSQL-Volume aus dem letzten Backup
wiederhergestellt werden; das Migrationsskript ist abwärtskompatibel für
Minor-Versionen, aber nicht für Major-Downgrades. Vor jedem Rollback sollte
daher das letzte Datenbank-Backup unter
`/mnt/rackstationms/backup/vps2.schaefer.zone/postgres/` geprüft werden.

## Backups

Die PostgreSQL-Datenbank wird täglich um 03:00 EDT über das
`nightly.sh`-Skript aus `schaeferms/ci-templates` auf die Synology
RackStation gesichert, und zwar als `pg_dump` (Custom-Format) plus
parallelem Filesystem-Snapshot des NFS-Mounts. Die Aufbewahrung beträgt
30 Tage, ältere Backups werden automatisch gelöscht. Für einen Restore wird
das Dump mit `pg_restore --clean --if-exists --dbname=synapse dump.fc`
eingespielt, was idempotent ist und bestehende Tabellen vorher löscht.
Zusätzlich kann jederzeit ein JSON-Export über `/admin/export` als
Notfallbackup gezogen werden, der alle Minds, Memories, Tasks und Webhooks
enthält, aber keine Benutzerkonten (die sind durch JWT/Passwort-Hashes
geschützt und nicht über die API exportierbar).

## Health-Check

Der Endpunkt `GET /health` liefert einen 200-Status mit JSON-Body zurück, der
neben `"status":"ok"` auch die aktuelle Commit-SHA, die Uptime und die
gecachten globalen Statistiken (Anzahl Minds, Memories, Users) enthält. Die
Statistiken werden 10 Sekunden lang gecacht, um `COUNT(*)`-Queries auf
jeden Health-Check zu vermeiden. Der Swarm-Healthcheck ist auf diesen
Endpunkt konfiguriert und expected einen 200-Status innerhalb von 30 Sekunden;
schlägt der Check dreimal hintereinander fehl, markiert Swarm den Task als
`unhealthy` und startet ihn neu. Im Reverse-Proxy-Logging sollte
`/health` ausgefiltert werden, weil sonst die Access-Logs durch Swarm-Polls
überflutet werden.

## Skalierung

Synapse ist zustandslos und kann horizontal skaliert werden, indem der
Swarm-Service über `docker service scale schaefer_memory-api=N` repliziert
wird. Die PostgreSQL-Datenbank bleibt ein Single-Point-of-Truth; für höhere
Last empfiehlt sich ein Connection-Pooler wie PgBouncer zwischen Synapse und
Postgres. Die Hilfsdienste `ssh-proxy` und `browser-proxy` können ebenfalls
skaliert werden, allerdings ist der Chrome-Container ressourcenhungrig
(~500 MB RAM pro Instanz) und sollte nur bei Bedarf hochskaliert werden.
Web-Push-Subscriptions werden in der Datenbank gespeichert und sind damit
replikationsfähig; VAPID-Keys müssen über Umgebungsvariablen einheitlich
verteilt sein, damit alle Replikate dieselben Push-Notifications
auslösen können.


## Monitoring & Health

Der Endpunkt `GET /health` liefert ein JSON-Objekt mit dem Status `ok`,
der aktuellen Serverzeit, der Anzahl registrierter Minds, der Anzahl
gespeicherter Erinnerungen sowie der PostgreSQL-Pool-Statistik
(`total`, `idle`, `waiting`). Der Docker-Swarm-Healthcheck ruft diesen
Endpunkt alle 30 Sekunden auf und markiert den Container nach drei
aufeinanderfolgenden Fehlern als `unhealthy`, was den Swarm veranlasst,
den Container neu zu starten. Extern wird `/health` vom nginx-Reverse-Proxy
auf `https://synapse.schaefer.zone/health` ohne Authentifizierung
weitergeleitet, sodass externe Uptime-Monitoring-Dienste (UptimeRobot,
BetterStack) den Status prüfen können.

Logs werden im JSON-Format auf stdout geschrieben und vom Docker-Daemon
pro Service gesammelt; auf dem Swarm-Manager lassen sie sich über
`docker service logs schaefer_memory-api` abfragen. Für die langfristige
Speicherung werden die Logs über Filebeat an einen zentralen
ELK-Stack weitergeleitet, der im schaeferms-Infra-Netzwerk läuft.
Vorgehensweise bei Incident: (1) Health-Status prüfen, (2) letzte 200
Log-Zeilen des Services ziehen, (3) bei Datenbankfehlern
`docker exec -it postgres psql -U synapse -d synapse -c "SELECT count(*)
FROM memories"` ausführen, um die Erreichbarkeit der DB zu validieren,
(4) bei Bedarf den Service auf den letzten stabilen Tag zurückrollen
(`docker service update --image ...:$SHA schaefer_memory-api`).

## Backup & Restore

Die Persistenz ist auf zwei Volumes aufgeteilt: das NFS-Mount
`/mnt/rackstationms/cluster/memory-api` nimmt Datei-Uploads und
Recovery-Dumps auf, das Volume `/mnt/rackstationms/cluster/postgres`
hält das relationale Datenbank-Cluster. Beide Volumes liegen auf der
Synology RackStation und werden dort täglich inkrementell per Synology
Snapshot-Manager gesichert; wöchentlich erfolgt ein Vollbackup auf ein
externes Backup-Target. Für einen Restore wird der betroffene Container
gestoppt, das Volume zurückgespielt und der Container neu gestartet.

Für logische PostgreSQL-Backups steht das Skript
`tools/pg_dump_synapse.sh` zur Verfügung (im Infra-Repo), das
`pg_dump --format=custom` ausführt und das Resultat mit GPG verschlüsselt
ablegt. Ein Restore läuft dann über `pg_restore --clean --if-exists
--dbname=synapse <dump.gpg>`. Für Teilrestores einzelner Minds kann der
`/admin/export`-Endpunkt genutzt werden, der ein JSON-Dump eines Minds
erzeugt, das über `/admin/import` in eine andere Synapse-Instanz
eingespielt werden kann. Die Recovery-Dump-Logik im `entrypoint.sh`
erlaubt es zudem, eine `recovery_dump.json` unter `/app/data/` abzulegen,
die beim allerersten Start des Containers automatisch importiert wird;
dieser Pfad wird für Migrationen von SQLite nach PostgreSQL genutzt.
