import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Fresh temp DB per test process. Tests fork (pool: 'forks'), so each
// test file gets its own DB without colliding.
const tmpDir = mkdtempSync(join(tmpdir(), 'synapse-test-'));
process.env.DB_PATH = join(tmpDir, 'test.db');
process.env.JWT_SECRET = 'test-secret-for-vitest';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';

// Disable SMTP and Web Push so they don't try network calls during tests.
process.env.SMTP_HOST = '';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
process.env.VAPID_SUBJECT = '';

// Clean up on exit
process.on('exit', () => {
  try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
});
