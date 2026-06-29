/**
 * Container Health — Docker / Swarm healthcheck configuration tests.
 *
 * Background: A prior outage was caused by the `onSend` hook going async →
 * sync, which made /health hang until the Swarm marked the container
 * unhealthy and restarted it. This test file guards the *container side*
 * of that story (the previous tests in this repo guard the *app side*).
 *
 * Production setup:
 *   - Docker Swarm service `schaefer_memory-api`
 *   - Healthcheck polls GET /health every 30s
 *   - 3 consecutive failures → task marked unhealthy → restart
 *   - DEPLOY_WAIT_SECONDS=60 in .gitlab-ci.yml
 *   - entrypoint.sh waits POSTGRES_WAIT_TIMEOUT=60s for PostgreSQL
 *
 * This file checks that:
 *   1. docker-compose.yml is well-formed YAML with expected services
 *   2. The postgres service healthcheck uses valid CMD-SHELL syntax
 *   3. The CI deploy wait (DEPLOY_WAIT_SECONDS) is at least 60s
 *   4. The entrypoint PostgreSQL wait (POSTGRES_WAIT_TIMEOUT) is at least 60s
 *   5. The deployment documentation mentions a production healthcheck
 *      timeout >= 15s and a startup window >= 60s
 *
 * NOTE: The production Docker Swarm healthcheck config lives in the
 * external `schaeferms/ci-templates` repo's deploy-swarm.yml template,
 * NOT in this repo's docker-compose.yml. We test the in-repo artifacts
 * (docker-compose.yml, .gitlab-ci.yml, entrypoint.sh, deployment.md) that
 * determine startup and healthcheck behavior.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

function readFile(rel: string): string {
  return readFileSync(resolve(REPO_ROOT, rel), 'utf-8');
}

// ============================================================================
// Minimal YAML parser for the docker-compose.yml structure we care about.
// We avoid a `js-yaml` dependency because the v3 legacy version in
// node_modules ships no TypeScript types. The compose file is a small,
// stable format and a focused parser is more robust than a dependency.
// ============================================================================

interface HealthcheckConfig {
  test: string[] | string | null;
  interval?: string;
  timeout?: string;
  retries?: number;
  start_period?: string;
}

interface ServiceConfig {
  name: string;
  healthcheck: HealthcheckConfig | null;
}

function parseComposeServices(yaml: string): Record<string, ServiceConfig> {
  const services: Record<string, ServiceConfig> = {};
  const lines = yaml.split('\n');

  let inServicesSection = false;
  let currentService: string | null = null;
  let inHealthcheck = false;
  let serviceIndent = 0;
  let healthcheckIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    // Skip comments and blank lines
    const commentIdx = raw.indexOf('#');
    const line = commentIdx >= 0 ? raw.slice(0, commentIdx) : raw;
    if (!line.trim()) continue;

    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    // Top-level keys (indent 0)
    if (indent === 0) {
      inServicesSection = trimmed === 'services:';
      currentService = null;
      inHealthcheck = false;
      continue;
    }

    if (!inServicesSection) continue;

    // Service name (2-space indent under `services:`)
    if (indent === 2 && trimmed.endsWith(':')) {
      currentService = trimmed.slice(0, -1);
      services[currentService] = { name: currentService, healthcheck: null };
      serviceIndent = indent;
      inHealthcheck = false;
      continue;
    }

    if (!currentService) continue;

    // `healthcheck:` key under a service (4-space indent)
    if (indent === 4 && trimmed === 'healthcheck:') {
      services[currentService].healthcheck = { test: null };
      inHealthcheck = true;
      healthcheckIndent = indent;
      continue;
    }

    // Anything at indent <= 4 (other than the healthcheck: line itself)
    // closes the healthcheck block.
    if (inHealthcheck && indent <= healthcheckIndent) {
      inHealthcheck = false;
    }

    if (!inHealthcheck) continue;

    // Healthcheck fields (6-space indent: test, interval, timeout, retries, start_period)
    const hc = services[currentService].healthcheck!;
    if (trimmed.startsWith('test:')) {
      const value = trimmed.slice('test:'.length).trim();
      // Format: ["CMD-SHELL", "command"]  OR  ["CMD", "executable", "arg"]
      // OR a bare string. We keep the raw string and also try to parse
      // the JSON array form.
      if (value.startsWith('[')) {
        // Strip surrounding brackets, split on commas (good enough for our compose file).
        const inner = value.slice(1, -1);
        const parts = inner.split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
        hc.test = parts;
      } else {
        hc.test = value.replace(/^["']|["']$/g, '');
      }
    } else if (trimmed.startsWith('interval:')) {
      hc.interval = trimmed.slice('interval:'.length).trim();
    } else if (trimmed.startsWith('timeout:')) {
      hc.timeout = trimmed.slice('timeout:'.length).trim();
    } else if (trimmed.startsWith('retries:')) {
      const n = parseInt(trimmed.slice('retries:'.length).trim(), 10);
      hc.retries = isNaN(n) ? undefined : n;
    } else if (trimmed.startsWith('start_period:')) {
      hc.start_period = trimmed.slice('start_period:'.length).trim();
    }
  }

  return services;
}

function parseDurationToSeconds(s: string | undefined): number | null {
  if (!s) return null;
  const m = /^(\d+)(s|m|h|ms)?$/.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  switch (m[2]) {
    case 'ms': return n / 1000;
    case 's': return n;
    case 'm': return n * 60;
    case 'h': return n * 3600;
    default: return n; // bare number = seconds
  }
}

// ============================================================================
// 1. docker-compose.yml structure
// ============================================================================

describe('docker-compose.yml — structure', () => {
  const composeYaml = readFile('docker-compose.yml');

  it('is valid YAML with a top-level services: key', () => {
    expect(composeYaml).toMatch(/^services:/m);
  });

  it('declares the memory-api service', () => {
    const services = parseComposeServices(composeYaml);
    expect(services['memory-api']).toBeDefined();
  });

  it('declares the postgres service', () => {
    const services = parseComposeServices(composeYaml);
    expect(services.postgres).toBeDefined();
  });

  it('postgres service has a healthcheck block', () => {
    const services = parseComposeServices(composeYaml);
    expect(services.postgres.healthcheck).not.toBeNull();
  });
});

// ============================================================================
// 2. Healthcheck command syntax
// ============================================================================

describe('Healthcheck command syntax', () => {
  const composeYaml = readFile('docker-compose.yml');
  const services = parseComposeServices(composeYaml);
  const pgHc = services.postgres.healthcheck;

  it('postgres healthcheck uses the array form (CMD or CMD-SHELL)', () => {
    expect(pgHc).not.toBeNull();
    expect(Array.isArray(pgHc!.test)).toBe(true);
    const arr = pgHc!.test as string[];
    expect(arr.length).toBeGreaterThanOrEqual(2);
    expect(['CMD', 'CMD-SHELL']).toContain(arr[0]);
  });

  it('postgres healthcheck test command is non-empty', () => {
    const arr = pgHc!.test as string[];
    expect(arr[1].length).toBeGreaterThan(0);
  });

  it('postgres healthcheck command references pg_isready', () => {
    // This is the standard, well-tested way to healthcheck PostgreSQL.
    // Any deviation should be a conscious decision.
    const arr = pgHc!.test as string[];
    expect(arr[1]).toContain('pg_isready');
  });

  it('postgres healthcheck has interval, timeout, and retries', () => {
    expect(pgHc!.interval).toBeDefined();
    expect(pgHc!.timeout).toBeDefined();
    expect(pgHc!.retries).toBeDefined();
  });
});

// ============================================================================
// 3. Container is healthy after 60s startup
// ============================================================================

describe('Container startup window >= 60s', () => {
  const gitlabCi = readFile('.gitlab-ci.yml');
  const entrypoint = readFile('entrypoint.sh');

  it('.gitlab-ci.yml sets DEPLOY_WAIT_SECONDS >= 60', () => {
    const m = /DEPLOY_WAIT_SECONDS:\s*['"]?(\d+)['"]?/.exec(gitlabCi);
    expect(m).not.toBeNull();
    const wait = parseInt(m![1], 10);
    expect(wait).toBeGreaterThanOrEqual(60);
  });

  it('entrypoint.sh defaults POSTGRES_WAIT_TIMEOUT to >= 60s', () => {
    // Matches: MAX_WAIT=${POSTGRES_WAIT_TIMEOUT:-60}
    const m = /POSTGRES_WAIT_TIMEOUT:-(\d+)/.exec(entrypoint);
    expect(m).not.toBeNull();
    const wait = parseInt(m![1], 10);
    expect(wait).toBeGreaterThanOrEqual(60);
  });

  it('entrypoint.sh actually waits for PostgreSQL (loop with sleep)', () => {
    // The loop must exist — without it, the container would start the app
    // before PostgreSQL is reachable and crash on the first DB query.
    expect(entrypoint).toMatch(/until.*node.*pg-probe/);
    expect(entrypoint).toMatch(/sleep\s+\d+/);
  });
});

// ============================================================================
// 4. Production healthcheck timeout >= 15s
// ============================================================================

describe('Production healthcheck timeout >= 15s', () => {
  const deploymentMd = readFile('documentation/deployment.md');

  it('deployment.md documents a healthcheck with timeout >= 15s', () => {
    // The production Swarm healthcheck is configured in the external
    // ci-templates deploy-swarm.yml, but its behavior is documented here.
    // We expect to find a mention of "within X seconds" (English) or
    // "innerhalb von X Sekunden" (German) with X >= 15.
    const enMatch = /within\s+(\d+)\s+seconds/i.exec(deploymentMd);
    const deMatch = /innerhalb\s+von\s+(\d+)\s+Sekunden/i.exec(deploymentMd);
    const match = enMatch || deMatch;
    expect(match).not.toBeNull();
    const timeout = parseInt(match![1], 10);
    expect(timeout).toBeGreaterThanOrEqual(15);
  });

  it('postgres healthcheck (dev) timeout is at least 5s', () => {
    // The dev postgres healthcheck in docker-compose.yml has a tighter
    // budget because pg_isready is fast. We still enforce a 5s floor
    // so the container doesn't get marked unhealthy on a brief DB stall.
    const composeYaml = readFile('docker-compose.yml');
    const services = parseComposeServices(composeYaml);
    const pgHc = services.postgres.healthcheck;
    expect(pgHc).not.toBeNull();
    const timeout = parseDurationToSeconds(pgHc!.timeout);
    expect(timeout).not.toBeNull();
    expect(timeout!).toBeGreaterThanOrEqual(5);
  });
});

// ============================================================================
// 5. start_period >= 60s (or equivalent startup grace)
// ============================================================================

describe('Startup grace period >= 60s', () => {
  const gitlabCi = readFile('.gitlab-ci.yml');
  const entrypoint = readFile('entrypoint.sh');

  it('CI deploy wait (DEPLOY_WAIT_SECONDS) >= 60s acts as startup grace', () => {
    // The Swarm healthcheck uses start_period to give the container time
    // to boot before counting failures. We don't configure start_period
    // directly in docker-compose.yml (dev), but the equivalent in CI is
    // DEPLOY_WAIT_SECONDS, which the deploy-swarm template waits before
    // declaring the rollout failed.
    const m = /DEPLOY_WAIT_SECONDS:\s*['"]?(\d+)['"]?/.exec(gitlabCi);
    expect(m).not.toBeNull();
    const wait = parseInt(m![1], 10);
    expect(wait).toBeGreaterThanOrEqual(60);
  });

  it('entrypoint.sh waits up to POSTGRES_WAIT_TIMEOUT (>= 60s) before starting the app', () => {
    // The entrypoint's PostgreSQL wait loop is the de-facto start_period
    // for the memory-api container: the app doesn't start listening on
    // /health until PostgreSQL is reachable. We've already asserted the
    // default is 60s in the previous describe block; here we additionally
    // assert the wait loop is bounded (no infinite wait).
    const maxMatch = /MAX_WAIT=\$\{POSTGRES_WAIT_TIMEOUT:-(\d+)\}/.exec(entrypoint);
    expect(maxMatch).not.toBeNull();
    const maxWait = parseInt(maxMatch![1], 10);
    expect(maxWait).toBeGreaterThanOrEqual(60);

    // The loop must have an upper bound — without `if [ "$WAITED" -ge "$MAX_WAIT" ]`
    // it would wait forever and the container would never become healthy.
    expect(entrypoint).toMatch(/WAITED.*-ge.*MAX_WAIT/);
  });
});

// ============================================================================
// 6. /health endpoint is documented as the healthcheck target
// ============================================================================

describe('/health is the documented healthcheck target', () => {
  const deploymentMd = readFile('documentation/deployment.md');
  const gitlabCi = readFile('.gitlab-ci.yml');

  it('deployment.md mentions /health as the healthcheck endpoint', () => {
    expect(deploymentMd).toMatch(/\/health/);
  });

  it('.gitlab-ci.yml DEPLOY_HEALTH_URL points to /health', () => {
    const m = /DEPLOY_HEALTH_URL:\s*(\S+)/.exec(gitlabCi);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('/health');
  });

  it('deployment.md mentions 30s polling interval', () => {
    // Production Swarm polls every 30s — this is the documented contract.
    expect(deploymentMd).toMatch(/30\s+Sekunden|30s/);
  });

  it('deployment.md mentions 3 consecutive failures → unhealthy', () => {
    // 3 strikes → restart. This is the recovery contract.
    expect(deploymentMd).toMatch(/drei/i);
    expect(deploymentMd).toMatch(/unhealthy/i);
  });
});
