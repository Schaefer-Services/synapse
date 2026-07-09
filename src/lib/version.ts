/**
 * version.ts — Single source of truth for the Synapse version string.
 *
 * Reads the version from package.json at build time (via process.env.npm_package_version
 * when started via `npm start`) and exports it. Falls back to a hardcoded value
 * only when neither npm_package_version nor package.json is available (e.g.
 * during isolated test runs that don't go through npm).
 *
 * Usage:
 *   import { VERSION } from './lib/version.js';
 *   reply.send({ version: VERSION, ... });
 *
 * Urheber / Creator: Michael Schäfer, Schäfer Services
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const FALLBACK_VERSION = '1.6.3';

function readVersionFromPackageJson(): string | null {
  try {
    // Resolve relative to this module file: src/lib/version.ts → ../../package.json
    const moduleDir = dirname(fileURLToPath(import.meta.url));
    // In compiled JS: dist/lib/version.js → ../../package.json
    // In TS source: src/lib/version.ts → ../../package.json
    const candidates = [
      resolve(moduleDir, '..', '..', 'package.json'),
      resolve(process.cwd(), 'package.json'),
    ];
    for (const pkgPath of candidates) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
        if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
          return pkg.version.trim();
        }
      } catch {
        // try next candidate
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * The Synapse version string. Resolution order:
 *   1. process.env.npm_package_version (set by npm start)
 *   2. package.json version field (read at runtime)
 *   3. FALLBACK_VERSION constant
 */
export const VERSION: string =
  (process.env.npm_package_version && process.env.npm_package_version.trim()) ||
  readVersionFromPackageJson() ||
  FALLBACK_VERSION;
