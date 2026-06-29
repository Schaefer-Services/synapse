/**
 * Admin Import/Export — bulk import and export for ALL entity types across all users.
 *
 * Routes:
 *   GET  /admin/panel/export            – Export dashboard (entity selection, options)
 *   GET  /admin/panel/export/run        – Execute export, returns downloadable JSON
 *   GET  /admin/panel/export/user/:id   – Quick export single user
 *   GET  /admin/panel/import            – Import dashboard (upload / paste)
 *   POST /admin/panel/import/upload     – Process import (preview)
 *   POST /admin/panel/import/execute    – Execute confirmed import
 *   POST /admin/panel/import/purge      – DANGEROUS: delete all data for entity type
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  listAllUsers,
  listAllMinds,
  listAllMemories,
  listAllTasks,
  listAllScripts,
  listAllComputers,
  createUserAdmin,
  createMind,
  storeMemory,
  importMind,
  importIntoMind,
  getUserById,
  pool,
} from '../../db/index.js';
import {
  requireAdmin,
  adminShell,
  flashMessage,
  escapeHtml,
  formatDate,
} from './shared.js';

// ---------------------------------------------------------------------------
// Column name sanitizer for dynamic SQL (F5-Iter3: prevent SQL injection)
// ---------------------------------------------------------------------------

/** Regex: only lowercase alphanumeric + underscore, must start with letter/underscore */
const COL_NAME_RE = /^[a-z_][a-z0-9_]*$/;

/** Per-table column whitelist cache (populated from information_schema) */
const colWhitelistCache = new Map<string, string[]>();

/**
 * Validate and filter column names against a regex AND the actual DB schema.
 * Returns only those column names that exist in the target table.
 * Throws if ANY key fails the regex (even if it would be filtered out by schema check).
 */
async function sanitizeImportCols(rawCols: string[], tableName: string): Promise<string[]> {
  // Step 1: Regex validation — reject anything that looks like SQL injection
  for (const c of rawCols) {
    if (!COL_NAME_RE.test(c)) {
      throw new Error(`Invalid column name: "${c}" — only lowercase a-z, 0-9, underscore allowed, must start with letter/underscore`);
    }
  }

  // Step 2: Schema whitelist — only allow columns that actually exist in the table
  let whitelist = colWhitelistCache.get(tableName);
  if (!whitelist) {
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = $1`,
      [tableName]
    );
    whitelist = rows.map((r: any) => r.column_name as string);
    colWhitelistCache.set(tableName, whitelist);
  }

  // Step 3: Intersect — only keep columns present in both sets
  const safe = rawCols.filter(c => whitelist!.includes(c));
  if (safe.length === 0 && rawCols.length > 0) {
    throw new Error(`None of the provided columns exist in table "${tableName}"`);
  }
  return safe;
}

/** Max items per entity type in a single import (F5-Iter3: prevent event-loop blocking) */
const MAX_IMPORT_ITEMS_PER_ENTITY = 5000;

// ---------------------------------------------------------------------------
// Entity type definitions
// ---------------------------------------------------------------------------

interface EntityDef {
  key: string;
  label: string;
  icon: string;
  table: string;
  purgeable: boolean; // false for users (too destructive)
}

const ENTITY_TYPES: EntityDef[] = [
  { key: 'users',            label: 'Users',            icon: '👥', table: 'users',              purgeable: false },
  { key: 'minds',            label: 'Minds',            icon: '🧠', table: 'minds',              purgeable: false },
  { key: 'memories',         label: 'Memories',         icon: '💾', table: 'memories',           purgeable: true },
  { key: 'tasks',            label: 'Tasks',            icon: '📋', table: 'agent_tasks',        purgeable: true },
  { key: 'scripts',          label: 'Scripts',          icon: '📜', table: 'agent_scripts',      purgeable: true },
  { key: 'computers',        label: 'Computers',        icon: '🖥️', table: 'computers',          purgeable: true },
  { key: 'cron_jobs',        label: 'Cron Jobs',        icon: '⏰', table: 'cron_jobs',          purgeable: true },
  { key: 'webhooks',         label: 'Webhooks',         icon: '🔗', table: 'webhooks',           purgeable: true },
  { key: 'variables',        label: 'Variables',        icon: '🔧', table: 'variables',          purgeable: true },
  { key: 'audit_log',        label: 'Audit Log',        icon: '📝', table: 'audit_log',          purgeable: true },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Parse a date string (YYYY-MM-DD) to epoch seconds, or undefined. */
function parseDateOpt(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const d = new Date(val);
  if (isNaN(d.getTime())) return undefined;
  return Math.floor(d.getTime() / 1000);
}

/** Build WHERE clause fragment for date range filtering. */
function dateRangeClause(from?: number, to?: number, col = 'created_at'): string {
  const parts: string[] = [];
  if (from) parts.push(`${col} >= ${from}`);
  if (to) parts.push(`${col} <= ${to}`);
  return parts.length ? ' AND ' + parts.join(' AND ') : '';
}

/** Build WHERE clause fragment for user filtering. */
function userFilterClause(userId?: string, col = 'user_id'): string {
  if (!userId) return '';
  // Validate userId is a UUID to prevent SQL injection (all our IDs are UUIDs)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return ''; // invalid userId — skip filter
  }
  return ` AND ${col} = '${userId}'`;
}

/** Allowed table names for export (prevents SQL injection via table name). */
const ALLOWED_EXPORT_TABLES = new Set([
  'users', 'minds', 'memories', 'agent_tasks', 'agent_scripts',
  'computers', 'cron_jobs', 'webhooks', 'variables', 'audit_log',
]);

/** Allowed ORDER BY expressions for fetchTable (E2-14: prevent SQL injection via orderBy). */
const SAFE_ORDER_BY = new Set([
  'created_at ASC', 'created_at DESC', 'id ASC', 'id DESC',
]);

/** Run a raw SQL query and return rows. */
async function rawQuery(sql: string, params?: any[]): Promise<any[]> {
  const result = await pool.query(sql, params);
  return result.rows;
}

/** Count rows in a table with optional filters. */
async function countTable(table: string, extraWhere = '', params: any[] = []): Promise<number> {
  if (!ALLOWED_EXPORT_TABLES.has(table)) return 0;
  const sql = `SELECT COUNT(*) AS cnt FROM ${table} WHERE 1=1${extraWhere}`;
  const rows = await rawQuery(sql, params);
  return Number(rows[0]?.cnt ?? 0);
}

/** E2-8: Safety cap for fetchTable — prevents OOM on large tables. */
const FETCH_TABLE_LIMIT = 100_000;

/** D5-16: Columns to EXCLUDE from data exports (sensitive credentials). */
const EXPORT_EXCLUDE_COLUMNS: Record<string, string[]> = {
  minds: ['mind_key'],
  webhooks: ['secret'],
  users: ['password_hash'],
};

/** Fetch rows from a table with optional filters. */
async function fetchTable(table: string, extraWhere = '', orderBy = 'created_at DESC', params: any[] = []): Promise<any[]> {
  if (!ALLOWED_EXPORT_TABLES.has(table)) return [];
  // E2-14: Reject unrecognised ORDER BY expressions
  if (!SAFE_ORDER_BY.has(orderBy)) {
    orderBy = 'created_at DESC';
  }
  // D5-16: Exclude sensitive columns (mind_key, webhook secret, password_hash)
  const exclude = EXPORT_EXCLUDE_COLUMNS[table];
  let sql: string;
  if (exclude && exclude.length > 0) {
    // Use a subquery to get column names, then exclude sensitive ones
    // This is safer than hardcoding column lists that can drift from schema
    const colResult = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
      [table]
    );
    const cols = colResult.rows
      .map((r: any) => r.column_name)
      .filter((c: string) => !exclude.includes(c));
    if (cols.length === 0) return [];
    sql = `SELECT ${cols.join(', ')} FROM ${table} WHERE 1=1${extraWhere} ORDER BY ${orderBy} LIMIT ${FETCH_TABLE_LIMIT}`;
  } else {
    sql = `SELECT * FROM ${table} WHERE 1=1${extraWhere} ORDER BY ${orderBy} LIMIT ${FETCH_TABLE_LIMIT}`;
  }
  return rawQuery(sql, params);
}

// ---------------------------------------------------------------------------
// Export data collection
// ---------------------------------------------------------------------------

async function collectExportData(
  entities: string[],
  userId?: string,
  from?: number,
  to?: number,
  includeMemoriesContent = true,
): Promise<Record<string, any[]>> {
  const result: Record<string, any[]> = {};

  // E3-10: Pre-fetch mind IDs once if needed by memories/audit_log with userId.
  let mindIds: string[] | null = null;
  if (userId && (entities.includes('memories') || entities.includes('audit_log'))) {
    const mindRows = await rawQuery(`SELECT id FROM minds WHERE user_id = $1`, [userId]);
    mindIds = mindRows.map((r: any) => r.id);
  }

  // E3-10: Build independent fetch promises for parallel execution.
  // Entities with complex per-entity logic (users, memories, audit_log) are
  // collected separately and awaited after the parallel batch.
  type EntityPromise = { key: string; promise: Promise<any[]> };
  const parallel: EntityPromise[] = [];

  for (const entity of entities) {
    const def = ENTITY_TYPES.find(e => e.key === entity);
    if (!def) continue;

    switch (entity) {
      case 'users': {
        // Users needs in-memory filtering, handle separately
        let rows = await listAllUsers();
        if (userId) rows = rows.filter((u: any) => u.id === userId);
        if (from || to) {
          rows = rows.filter((u: any) => {
            if (from && u.created_at < from) return false;
            if (to && u.created_at > to) return false;
            return true;
          });
        }
        // Strip password hashes from export
        result.users = rows.map((u: any) => {
          const { password_hash, ...safe } = u;
          return { ...safe, _password_hash_removed: true };
        });
        break;
      }

      case 'memories': {
        const where = dateRangeClause(from, to, 'memories.created_at');
        if (userId) {
          if (!mindIds || mindIds.length === 0) {
            result.memories = [];
          } else {
            const placeholders = mindIds.map((_: any, i: number) => `$${i + 1}`).join(',');
            let memSql = `SELECT ${includeMemoriesContent ? '*' : 'id, mind_id, category, key, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by'} FROM memories WHERE mind_id IN (${placeholders})${where.replace(/created_at/g, 'memories.created_at')}`;
            result.memories = await rawQuery(memSql, mindIds);
          }
        } else {
          let memSql = `SELECT ${includeMemoriesContent ? '*' : 'id, mind_id, category, key, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by'} FROM memories WHERE 1=1${where}`;
          result.memories = await rawQuery(memSql);
        }
        break;
      }

      case 'audit_log': {
        let where = dateRangeClause(from, to);
        if (userId) {
          if (!mindIds || mindIds.length === 0) {
            result.audit_log = [];
          } else {
            const placeholders = mindIds.map((_: any, i: number) => `$${i + 1}`).join(',');
            where += ` AND mind_id IN (${placeholders})`;
            result.audit_log = await rawQuery(
              `SELECT * FROM audit_log WHERE 1=1${where} ORDER BY created_at DESC`,
              mindIds
            );
          }
        } else {
          result.audit_log = await fetchTable('audit_log', where);
        }
        break;
      }

      // E3-10: These entity types use simple fetchTable calls with no
      // cross-dependencies — collect as parallel promises.
      case 'minds': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to);
        parallel.push({ key: 'minds', promise: fetchTable('minds', where) });
        break;
      }
      case 'tasks': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to);
        parallel.push({ key: 'tasks', promise: fetchTable('agent_tasks', where) });
        break;
      }
      case 'scripts': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to, 'created_at');
        parallel.push({ key: 'scripts', promise: fetchTable('agent_scripts', where) });
        break;
      }
      case 'computers': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to, 'created_at');
        parallel.push({ key: 'computers', promise: fetchTable('computers', where) });
        break;
      }
      case 'cron_jobs': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to);
        parallel.push({ key: 'cron_jobs', promise: fetchTable('cron_jobs', where) });
        break;
      }
      case 'webhooks': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to);
        parallel.push({ key: 'webhooks', promise: fetchTable('webhooks', where) });
        break;
      }
      case 'variables': {
        const where = userFilterClause(userId, 'user_id') + dateRangeClause(from, to);
        parallel.push({ key: 'variables', promise: fetchTable('variables', where) });
        break;
      }
    }
  }

  // E3-10: Await all parallel entity fetches in a single round-trip.
  if (parallel.length > 0) {
    const settled = await Promise.allSettled(parallel.map(p => p.promise));
    for (let i = 0; i < settled.length; i++) {
      const entry = settled[i];
      if (entry.status === 'fulfilled') {
        result[parallel[i].key] = entry.value;
      }
      // On rejection, the entity simply won't appear in the export
      // (better than crashing the entire export).
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Import execution
// ---------------------------------------------------------------------------

interface ImportResults {
  created: number;
  skipped: number;
  errors: { entity: string; id?: string; error: string }[];
}

async function executeImport(
  data: Record<string, any[]>,
  mergeStrategy: 'skip' | 'overwrite' | 'error',
  dryRun: boolean,
): Promise<ImportResults> {
  const results: ImportResults = { created: 0, skipped: 0, errors: [] };

  for (const [entityType, items] of Object.entries(data)) {
    if (!Array.isArray(items)) {
      results.errors.push({ entity: entityType, error: 'Expected array, got ' + typeof items });
      continue;
    }

    // F5-Iter3: Cap items per entity to prevent event-loop blocking
    if (items.length > MAX_IMPORT_ITEMS_PER_ENTITY) {
      results.errors.push({ entity: entityType, error: `Too many items: ${items.length} exceeds limit of ${MAX_IMPORT_ITEMS_PER_ENTITY}` });
      continue;
    }

    for (const item of items) {
      try {
        if (dryRun) {
          // In dry-run mode, just count without creating
          results.created++;
          continue;
        }

        switch (entityType) {
          case 'users': {
            // Check if user already exists by email
            const existing = await rawQuery(
              `SELECT id FROM users WHERE email = $1`,
              [item.email]
            );
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'users', id: item.id, error: 'User already exists: ' + item.email });
                continue;
              }
              // overwrite: update existing user
              await pool.query(
                `UPDATE users SET display_name = $1, is_admin = $2, disabled = $3 WHERE email = $4`,
                [item.display_name || null, item.is_admin || 0, item.disabled || 0, item.email]
              );
              results.created++;
            } else {
              // Create new user with a random password (they'll need to reset it)
              const tempPassword = Math.random().toString(36).slice(2, 14);
              await createUserAdmin(
                item.email,
                tempPassword,
                item.display_name || undefined,
                item.is_admin === 1
              );
              results.created++;
            }
            break;
          }

          case 'minds': {
            const existing = await rawQuery(
              `SELECT id FROM minds WHERE id = $1 OR mind_key = $2`,
              [item.id, item.mind_key]
            );
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'minds', id: item.id, error: 'Mind already exists' });
                continue;
              }
              // overwrite
              await pool.query(
                `UPDATE minds SET name = $1, description = $2, last_access = $3 WHERE id = $4`,
                [item.name, item.description || null, item.last_access || null, item.id]
              );
              results.created++;
            } else {
              // Verify the user exists before creating mind
              const userExists = await rawQuery(`SELECT id FROM users WHERE id = $1`, [item.user_id]);
              if (userExists.length === 0) {
                results.errors.push({ entity: 'minds', id: item.id, error: 'Referenced user not found: ' + item.user_id });
                continue;
              }
              await pool.query(
                `INSERT INTO minds (id, user_id, name, description, mind_key, created_at, last_access) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [item.id, item.user_id, item.name, item.description || null, item.mind_key, item.created_at, item.last_access || null]
              );
              results.created++;
            }
            break;
          }

          case 'memories': {
            // Check if memory exists by id or by (mind_id, key)
            let existing: any[] = [];
            if (item.key) {
              existing = await rawQuery(
                `SELECT id FROM memories WHERE mind_id = $1 AND key = $2`,
                [item.mind_id, item.key]
              );
            } else {
              existing = await rawQuery(
                `SELECT id FROM memories WHERE id = $1`,
                [item.id]
              );
            }
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'memories', id: item.id, error: 'Memory already exists' });
                continue;
              }
              // overwrite
              await pool.query(
                `UPDATE memories SET category = $1, content = $2, tags = $3, priority = $4, updated_at = $5, expires_at = $6, source = $7, confidence = $8 WHERE id = $9`,
                [item.category, item.content, item.tags || '[]', item.priority || 'normal',
                 item.updated_at || Math.floor(Date.now() / 1000), item.expires_at || null,
                 item.source || 'agent', item.confidence ?? 1.0, existing[0].id]
              );
              results.created++;
            } else {
              await pool.query(
                `INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
                [item.id, item.mind_id, item.category, item.key || null, item.content,
                 item.tags || '[]', item.priority || 'normal', item.created_at,
                 item.updated_at || item.created_at, item.expires_at || null,
                 item.source || 'agent', item.confidence ?? 1.0,
                 item.verified_at || null, item.verified_by || null]
              );
              results.created++;
            }
            break;
          }

          case 'tasks': {
            const existing = await rawQuery(
              `SELECT id FROM agent_tasks WHERE id = $1`,
              [item.id]
            );
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'tasks', id: item.id, error: 'Task already exists' });
                continue;
              }
              results.skipped++; // overwrite not fully supported for tasks
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'agent_tasks');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO agent_tasks (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'scripts': {
            const existing = await rawQuery(
              `SELECT id FROM agent_scripts WHERE user_id = $1 AND name = $2`,
              [item.user_id, item.name]
            );
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'scripts', id: String(item.id), error: 'Script already exists: ' + item.name });
                continue;
              }
              await pool.query(
                `UPDATE agent_scripts SET content = $1, description = $2, language = $3, updated_at = $4 WHERE id = $5`,
                [item.content, item.description || null, item.language || 'bash',
                 Math.floor(Date.now() / 1000), existing[0].id]
              );
              results.created++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'agent_scripts');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO agent_scripts (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'computers': {
            const existing = await rawQuery(
              `SELECT id FROM computers WHERE id = $1 OR computer_token = $2`,
              [item.id, item.computer_token]
            );
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'computers', id: item.id, error: 'Computer already exists' });
                continue;
              }
              await pool.query(
                `UPDATE computers SET name = $1, platform = $2, disabled = $3 WHERE id = $4`,
                [item.name, item.platform || null, item.disabled || 0, existing[0].id]
              );
              results.created++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'computers');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO computers (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'cron_jobs': {
            const existing = item.id
              ? await rawQuery(`SELECT id FROM cron_jobs WHERE id = $1`, [item.id])
              : [];
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'cron_jobs', id: String(item.id), error: 'Cron job already exists' });
                continue;
              }
              results.skipped++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'cron_jobs');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO cron_jobs (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'webhooks': {
            const existing = item.id
              ? await rawQuery(`SELECT id FROM webhooks WHERE id = $1`, [item.id])
              : [];
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'webhooks', id: String(item.id), error: 'Webhook already exists' });
                continue;
              }
              results.skipped++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'webhooks');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO webhooks (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'variables': {
            const existing = item.id
              ? await rawQuery(`SELECT id FROM variables WHERE id = $1`, [item.id])
              : [];
            if (existing.length > 0) {
              if (mergeStrategy === 'skip') { results.skipped++; continue; }
              if (mergeStrategy === 'error') {
                results.errors.push({ entity: 'variables', id: String(item.id), error: 'Variable already exists' });
                continue;
              }
              results.skipped++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'variables');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO variables (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          case 'audit_log': {
            // Audit log entries are append-only; skip duplicates by ID
            const existing = item.id
              ? await rawQuery(`SELECT id FROM audit_log WHERE id = $1`, [item.id])
              : [];
            if (existing.length > 0) {
              results.skipped++;
            } else {
              const cols = await sanitizeImportCols(Object.keys(item).filter(k => item[k] !== undefined), 'audit_log');
              const vals = cols.map(k => item[k]);
              const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
              await pool.query(
                `INSERT INTO audit_log (${cols.join(',')}) VALUES (${placeholders})`,
                vals
              );
              results.created++;
            }
            break;
          }

          default:
            results.errors.push({ entity: entityType, error: 'Unknown entity type' });
        }
      } catch (err: any) {
        results.errors.push({
          entity: entityType,
          id: item?.id?.toString?.() || item?.name || '?',
          error: 'Import failed — check server logs',
        });
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export default async function adminImportExportRoutes(app: FastifyInstance) {

  // =====================================================================
  // GET /admin/panel/export — Export dashboard
  // =====================================================================
  app.get('/admin/panel/export', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const users = await listAllUsers();

    // Flash message from redirect
    const exportQuery = req.query as Record<string, string | undefined>;
    const exportFlashType = (exportQuery.error ? 'err' : exportQuery.flash_type) as 'ok' | 'err' | 'warn' | undefined;
    const exportFlashText = exportQuery.error || exportQuery.flash_text;
    const flash = (exportFlashType && exportFlashText) ? flashMessage(exportFlashType, exportFlashText) : '';

    // Count entities for display
    const counts: Record<string, number> = {};
    for (const def of ENTITY_TYPES) {
      try {
        counts[def.key] = await countTable(def.table);
      } catch {
        counts[def.key] = -1; // table may not exist
      }
    }

    const entityCheckboxes = ENTITY_TYPES.map(def => `
      <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer">
        <input type="checkbox" name="entities" value="${def.key}" checked style="width:auto">
        <span>${def.icon} ${def.label}</span>
        <span class="muted" style="margin-inline-start:auto">(${counts[def.key] >= 0 ? counts[def.key].toLocaleString() : 'N/A'})</span>
      </label>
    `).join('');

    const userOptions = users.map((u: any) =>
      `<option value="${escapeHtml(u.id)}">${escapeHtml(u.email)}${u.display_name ? ' (' + escapeHtml(u.display_name) + ')' : ''}</option>`
    ).join('');

    const quickExportUserLinks = users.slice(0, 20).map((u: any) =>
      `<a class="btn secondary" href="/admin/panel/export/user/${encodeURIComponent(u.id)}" style="font-size:0.8em">📦 ${escapeHtml(u.email)}</a>`
    ).join(' ');

    const html = `
      <h1>📤 Export Data</h1>
      <p class="muted">Bulk export all selected entity types as a downloadable JSON file. Password hashes are stripped from user exports.</p>

      ${flash ? `<div class="card" style="margin-bottom:16px;background:#1a3a26;border:1px solid var(--acc2)">${flash}</div>` : ''}

      <!-- Quick actions -->
      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Quick Actions</h3>
        <p>
          <a class="btn" href="/admin/panel/export/run?entities=users,minds,memories,tasks,scripts,computers,cron_jobs,webhooks,variables,audit_log" onclick="return confirm('Export ALL data? This may take a while for large datasets.')">📦 Export Everything</a>
        </p>
        <h4>Export by User</h4>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${quickExportUserLinks || '<span class="muted">No users found.</span>'}
          ${users.length > 20 ? `<span class="muted">…and ${users.length - 20} more</span>` : ''}
        </div>
      </div>

      <!-- Custom export form -->
      <form method="GET" action="/admin/panel/export/run">
        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-top:0">Entity Types</h3>
          <div class="grid2">
            ${entityCheckboxes}
          </div>
        </div>

        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-top:0">Options</h3>
          <div class="grid2">
            <div>
              <label>
                <input type="checkbox" name="includeContent" value="1" checked style="width:auto">
                Include memories content (uncheck for metadata only)
              </label>
            </div>
            <div>
              <label for="export-user">Filter by User</label>
              <select id="export-user" name="userId" style="width:100%">
                <option value="">— All Users —</option>
                ${userOptions}
              </select>
            </div>
          </div>
          <div class="grid2" style="margin-top:8px">
            <div>
              <label for="export-from">From Date</label>
              <input type="date" id="export-from" name="from" style="width:100%">
            </div>
            <div>
              <label for="export-to">To Date</label>
              <input type="date" id="export-to" name="to" style="width:100%">
            </div>
          </div>
        </div>

        <button type="submit" class="btn">🚀 Generate Export</button>
        <a class="btn secondary" href="/admin/panel/export" style="margin-inline-start:8px">Reset</a>
      </form>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Export Data', html, req));
  });

  // =====================================================================
  // GET /admin/panel/export/run — Execute export
  // =====================================================================
  app.get('/admin/panel/export/run', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as Record<string, string | undefined>;
    const entitiesParam = query.entities || '';
    const entities = entitiesParam.split(',').map(s => s.trim()).filter(Boolean);
    const userId = query.userId || undefined;
    const from = parseDateOpt(query.from);
    const to = parseDateOpt(query.to);
    const includeContent = query.includeContent !== '0';

    if (entities.length === 0) {
      return reply.redirect('/admin/panel/export?error=' + encodeURIComponent('No entity types selected'));
    }

    try {
      const data = await collectExportData(entities, userId, from, to, includeContent);

      // Compute summary
      const summary: Record<string, number> = {};
      for (const [key, items] of Object.entries(data)) {
        summary[key] = Array.isArray(items) ? items.length : 0;
      }

      const exportPayload = {
        _meta: {
          exported_at: new Date().toISOString(),
          exported_by: 'admin-import-export',
          entity_types: entities,
          filters: { userId: userId || null, from: from || null, to: to || null, includeContent },
          summary,
        },
        ...data,
      };

      const filename = `synapse-export-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const jsonStr = JSON.stringify(exportPayload, null, 2);

      return reply
        .header('Content-Type', 'application/json')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(jsonStr);
    } catch (err: any) {
      console.error('[export]', err); return reply.redirect('/admin/panel/export?error=' + encodeURIComponent('Export failed — check server logs'));
    }
  });

  // =====================================================================
  // GET /admin/panel/export/user/:id — Quick export single user
  // =====================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/export/user/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { id } = req.params;
    const user = await getUserById(id);
    if (!user) {
      return reply.redirect('/admin/panel/export?error=' + encodeURIComponent('User not found'));
    }

    try {
      const entities = ['minds', 'memories', 'tasks', 'scripts', 'computers'];
      const data = await collectExportData(entities, id, undefined, undefined, true);

      // Also add user record
      const allUsers = await listAllUsers();
      const userRecord = allUsers.find((u: any) => u.id === id);
      if (userRecord) {
        const { password_hash, ...safe } = userRecord;
        data.users = [{ ...safe, _password_hash_removed: true }];
      }

      const summary: Record<string, number> = {};
      for (const [key, items] of Object.entries(data)) {
        summary[key] = Array.isArray(items) ? items.length : 0;
      }

      const exportPayload = {
        _meta: {
          exported_at: new Date().toISOString(),
          exported_by: 'admin-import-export',
          entity_types: ['users', ...entities],
          filters: { userId: id, singleUserExport: true },
          summary,
        },
        ...data,
      };

      const safeName = (user.email || 'user').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `synapse-export-user-${safeName}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const jsonStr = JSON.stringify(exportPayload, null, 2);

      return reply
        .header('Content-Type', 'application/json')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(jsonStr);
    } catch (err: any) {
      console.error('[user-export]', err); return reply.redirect('/admin/panel/export?error=' + encodeURIComponent('User export failed — check server logs'));
    }
  });

  // =====================================================================
  // GET /admin/panel/import — Import dashboard
  // =====================================================================
  app.get('/admin/panel/import', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    // Flash message from redirect
    const importQuery = req.query as Record<string, string | undefined>;
    const importFlashType = (importQuery.error ? 'err' : importQuery.flash_type) as 'ok' | 'err' | 'warn' | undefined;
    const importFlashText = importQuery.error || importQuery.flash_text;
    const flash = (importFlashType && importFlashText) ? flashMessage(importFlashType, importFlashText) : '';
    const query = req.query as Record<string, string | undefined>;
    const previewData = query.preview ? null : null; // placeholder for future

    const entityCheckboxes = ENTITY_TYPES.map(def => `
      <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer">
        <input type="checkbox" name="entities" value="${def.key}" checked style="width:auto">
        <span>${def.icon} ${def.label}</span>
      </label>
    `).join('');

    const html = `
      <h1>📥 Import Data</h1>
      <p class="muted">Bulk import from a JSON file. Supports merge strategies for handling existing records.</p>

      ${flash ? `<div class="card" style="margin-bottom:16px;background:#1a3a26;border:1px solid var(--acc2)">${flash}</div>` : ''}

      <div class="card" style="margin-bottom:16px;border:1px solid var(--warn)">
        <h3 style="margin-top:0;color:var(--warn)">⚠️ Warning</h3>
        <p>Importing data can <strong>modify or overwrite</strong> existing records depending on your merge strategy. Always export a backup first.</p>
      </div>

      <form method="POST" action="/admin/panel/import/upload" enctype="multipart/form-data">
        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-top:0">Source</h3>
          <div class="grid2">
            <div>
              <label for="import-file">Upload JSON File</label>
              <input type="file" id="import-file" name="file" accept=".json" style="width:100%">
            </div>
            <div>
              <span>— or —</span>
              <span class="muted">Paste JSON below if no file</span>
            </div>
          </div>
          <div style="margin-top:8px">
            <label for="import-json">Paste JSON Content</label>
            <textarea id="import-json" name="jsonContent" rows="8" style="width:100%;font-family:monospace;font-size:0.85em" placeholder='{"users": [...], "minds": [...], "memories": [...]}'></textarea>
          </div>
        </div>

        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-top:0">Entity Types</h3>
          <p class="muted">Only import selected entity types. Uncheck types you want to skip.</p>
          <div class="grid2">
            ${entityCheckboxes}
          </div>
        </div>

        <div class="card" style="margin-bottom:16px">
          <h3 style="margin-top:0">Options</h3>
          <div class="grid2">
            <div>
              <label for="import-merge">Merge Strategy</label>
              <select id="import-merge" name="mergeStrategy" style="width:100%">
                <option value="skip">Skip — ignore existing records</option>
                <option value="overwrite">Overwrite — update existing records</option>
                <option value="error">Error — abort on duplicates</option>
              </select>
            </div>
            <div>
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:24px">
                <input type="checkbox" name="dryRun" value="1" checked style="width:auto">
                <span>Dry Run (preview only — no data written)</span>
              </label>
            </div>
          </div>
        </div>

        <button type="submit" class="btn">🔍 Analyze Import</button>
        <a class="btn secondary" href="/admin/panel/import" style="margin-inline-start:8px">Reset</a>
      </form>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Import Data', html, req));
  });

  // =====================================================================
  // POST /admin/panel/import/upload — Process import (preview)
  // =====================================================================
  app.post('/admin/panel/import/upload', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    let jsonStr = '';
    const body = req.body as any;

    // Try to get JSON from file upload or from textarea field
    if (body?.file) {
      // Fastify multipart: file is a stream/buffer depending on config
      if (typeof body.file === 'string') {
        jsonStr = body.file;
      } else if (body.file?.data) {
        jsonStr = body.file.data.toString('utf-8');
      } else if (Buffer.isBuffer(body.file)) {
        jsonStr = body.file.toString('utf-8');
      } else if (body.file?.value && Buffer.isBuffer(body.file.value)) {
        jsonStr = body.file.value.toString('utf-8');
      }
    }

    // Fallback to pasted JSON content
    if (!jsonStr && body?.jsonContent) {
      jsonStr = typeof body.jsonContent === 'string' ? body.jsonContent : '';
    }

    if (!jsonStr.trim()) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('No JSON data provided. Upload a file or paste JSON.'));
    }

    let parsed: Record<string, any>;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (err: any) {
      console.error('[import-parse]', err); return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('Invalid JSON — check server logs'));
    }

    // Strip _meta key (export metadata)
    const metaData = parsed._meta || null;
    const dataEntries: Record<string, any[]> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (key === '_meta') continue;
      if (Array.isArray(val)) {
        dataEntries[key] = val;
      }
    }

    if (Object.keys(dataEntries).length === 0) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('No importable data found in JSON. Expected keys like users, minds, memories, etc.'));
    }

    // Get selected entity types
    const selectedEntities = new Set<string>();
    if (body?.entities) {
      const raw = Array.isArray(body.entities) ? body.entities : [body.entities];
      for (const e of raw) {
        selectedEntities.add(String(e));
      }
    } else {
      // Default: all
      for (const key of Object.keys(dataEntries)) {
        selectedEntities.add(key);
      }
    }

    // Filter data to selected entities
    const filteredData: Record<string, any[]> = {};
    for (const [key, val] of Object.entries(dataEntries)) {
      if (selectedEntities.has(key)) {
        filteredData[key] = val;
      }
    }

    const mergeStrategy = (body?.mergeStrategy || 'skip') as string;
    const dryRun = body?.dryRun === '1' || body?.dryRun === true;

    // Run import as dry-run to get preview
    const previewResults = await executeImport(filteredData, mergeStrategy as any, true);

    // Build preview page
    const entitySummaryRows = Object.entries(filteredData).map(([key, items]) => {
      const def = ENTITY_TYPES.find(d => d.key === key);
      const label = def ? `${def.icon} ${def.label}` : key;
      return `
        <tr>
          <td>${label}</td>
          <td style="text-align:center">${items.length}</td>
          <td style="text-align:center">${key === 'users' ? '⚠️ passwords reset' : '✅'}</td>
        </tr>
      `;
    }).join('');

    const totalRecords = Object.values(filteredData).reduce((sum, arr) => sum + arr.length, 0);

    // Store import data in a temp server-side stash (encoded in a hidden form field)
    // We use base64 to safely embed JSON in HTML
    const stashB64 = Buffer.from(JSON.stringify(filteredData)).toString('base64');

    const metaInfo = metaData ? `
      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Export Metadata</h3>
<div class="table-wrap">
        <table>
          <tr><td class="muted">Exported At</td><td>${escapeHtml(metaData.exported_at || 'Unknown')}</td></tr>
          <tr><td class="muted">Source</td><td>${escapeHtml(metaData.exported_by || 'Unknown')}</td></tr>
          <tr><td class="muted">Entities</td><td>${escapeHtml((metaData.entity_types || []).join(', '))}</td></tr>
          ${metaData.filters?.userId ? `<tr><td class="muted">Filtered User</td><td>${escapeHtml(metaData.filters.userId)}</td></tr>` : ''}
        </table>
</div>
      </div>
    ` : '';

    const html = `
      <h1>📋 Import Preview</h1>
      <p class="muted">Review the data below before confirming the import.</p>

      ${metaInfo}

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Import Summary</h3>
<div class="table-wrap">
        <table>
          <tr><th>Entity Type</th><th style="text-align:center">Records</th><th style="text-align:center">Notes</th></tr>
          ${entitySummaryRows}
          <tr style="font-weight:bold;border-top:2px solid var(--border)">
            <td>Total</td>
            <td style="text-align:center">${totalRecords}</td>
            <td></td>
          </tr>
        </table>
</div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Settings</h3>
<div class="table-wrap">
        <table>
          <tr><td class="muted">Merge Strategy</td><td><strong>${escapeHtml(mergeStrategy)}</strong>
            ${mergeStrategy === 'overwrite' ? '<span style="color:var(--warn)"> — existing records will be updated!</span>' : ''}
            ${mergeStrategy === 'error' ? '<span style="color:var(--err)"> — import will abort on first duplicate!</span>' : ''}
          </td></tr>
          <tr><td class="muted">Mode</td><td><strong>${dryRun ? '🔍 Dry Run (no data written)' : '⚠️ Live Import'}</strong></td></tr>
        </table>
</div>
      </div>

      <form method="POST" action="/admin/panel/import/execute">
        <input type="hidden" name="data" value="${escapeHtml(stashB64)}">
        <input type="hidden" name="mergeStrategy" value="${escapeHtml(mergeStrategy)}">
        <input type="hidden" name="dryRun" value="${dryRun ? '1' : '0'}">
        <input type="hidden" name="confirmed" value="0" id="confirm-flag">

        <p>
          ${dryRun
            ? `<button type="submit" class="btn" onclick="document.getElementById('confirm-flag').value='0'; this.form.submit()">🔍 Run Dry Run</button>
               <button type="submit" class="btn" style="background:var(--warn)" onclick="if(confirm('Switch to LIVE import? Data will be written to the database!')){document.getElementById('confirm-flag').value='1';return true;}return false;">⚠️ Execute Live Import</button>`
            : `<button type="submit" class="btn" style="background:var(--err)" onclick="return confirm('CONFIRM: This will write ${totalRecords} records to the database. Are you sure?')">🚀 Execute Import (${totalRecords} records)</button>`
          }
          <a class="btn secondary" href="/admin/panel/import" style="margin-inline-start:8px">Cancel</a>
        </p>
      </form>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Import Preview', html, req));
  });

  // =====================================================================
  // POST /admin/panel/import/execute — Execute confirmed import
  // =====================================================================
  app.post('/admin/panel/import/execute', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as Record<string, string>;
    const stashB64 = body.data || '';
    const mergeStrategy = (body.mergeStrategy || 'skip') as 'skip' | 'overwrite' | 'error';
    const dryRun = body.dryRun === '1';
    const confirmed = body.confirmed === '1';

    if (!stashB64) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('No import data found. Please start over.'));
    }

    let filteredData: Record<string, any[]>;
    try {
      filteredData = JSON.parse(Buffer.from(stashB64, 'base64').toString('utf-8'));
    } catch {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('Corrupted import data. Please start over.'));
    }

    // If not confirmed and not dry-run, redirect back
    if (!confirmed && !dryRun) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('Import not confirmed. Please preview and confirm first.'));
    }

    // Execute the import
    const effectiveDryRun = dryRun || !confirmed;
    const results = await executeImport(filteredData, mergeStrategy, effectiveDryRun);

    // Build results page
    const entityResultRows = Object.entries(filteredData).map(([key, items]) => {
      const def = ENTITY_TYPES.find(d => d.key === key);
      const label = def ? `${def.icon} ${def.label}` : key;
      const entityErrors = results.errors.filter(e => e.entity === key);
      return `
        <tr>
          <td>${label}</td>
          <td style="text-align:center">${items.length}</td>
          <td style="text-align:center;color:var(--acc2)">${results.created}</td>
          <td style="text-align:center;color:var(--warn)">${results.skipped}</td>
          <td style="text-align:center;color:${entityErrors.length > 0 ? 'var(--err)' : 'var(--acc2)'}">${entityErrors.length}</td>
        </tr>
      `;
    }).join('');

    const errorDetails = results.errors.length > 0
      ? `
        <div class="card" style="margin-bottom:16px;border:1px solid var(--err)">
          <h3 style="margin-top:0;color:var(--err)">❌ Errors (${results.errors.length})</h3>
          <div style="max-height:300px;overflow-y:auto">
<div class="table-wrap">
            <table>
              <tr><th>Entity</th><th>ID/Name</th><th>Error</th></tr>
              ${results.errors.slice(0, 100).map(e => `
                <tr>
                  <td>${escapeHtml(e.entity)}</td>
                  <td class="muted">${escapeHtml(e.id || '?')}</td>
                  <td style="color:var(--err)">${escapeHtml(e.error)}</td>
                </tr>
              `).join('')}
              ${results.errors.length > 100 ? `<tr><td colspan="3" class="muted">…and ${results.errors.length - 100} more errors</td></tr>` : ''}
            </table>
</div>
          </div>
        </div>
      `
      : '';

    const html = `
      <h1>${effectiveDryRun ? '🔍 Dry Run Results' : '✅ Import Results'}</h1>
      <p class="muted">${effectiveDryRun ? 'No data was written. This was a preview only.' : 'Import has been executed. Review the results below.'}</p>

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Summary</h3>
<div class="table-wrap">
        <table>
          <tr><th>Entity Type</th><th style="text-align:center">Total</th><th style="text-align:center">Processed</th><th style="text-align:center">Skipped</th><th style="text-align:center">Errors</th></tr>
          ${entityResultRows}
          <tr style="font-weight:bold;border-top:2px solid var(--border)">
            <td>Total</td>
            <td style="text-align:center">${Object.values(filteredData).reduce((s, a) => s + a.length, 0)}</td>
            <td style="text-align:center;color:var(--acc2)">${results.created}</td>
            <td style="text-align:center;color:var(--warn)">${results.skipped}</td>
            <td style="text-align:center;color:${results.errors.length > 0 ? 'var(--err)' : 'var(--acc2)'}">${results.errors.length}</td>
          </tr>
        </table>
</div>
      </div>

      ${errorDetails}

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-top:0">Settings Used</h3>
<div class="table-wrap">
        <table>
          <tr><td class="muted">Merge Strategy</td><td>${escapeHtml(mergeStrategy)}</td></tr>
          <tr><td class="muted">Mode</td><td>${effectiveDryRun ? 'Dry Run' : 'Live Import'}</td></tr>
        </table>
</div>
      </div>

      <p>
        ${effectiveDryRun && results.errors.length === 0
          ? `<a class="btn" href="/admin/panel/import">📥 Go to Import (to run live)</a>`
          : ''}
        <a class="btn secondary" href="/admin/panel/export">📤 Export Data</a>
        <a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a>
      </p>
    `;

    return reply.type('text/html').send(await adminShell('Import Results', html, req));
  });

  // =====================================================================
  // POST /admin/panel/import/purge — DANGEROUS: Delete all data for entity type
  // =====================================================================
  app.post('/admin/panel/import/purge', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as Record<string, string>;
    const entityType = (body.entityType || body.entity_type || '').trim().toLowerCase();
    const confirm = (body.confirm || '').trim();

    // Validate entity type
    const def = ENTITY_TYPES.find(d => d.key === entityType);
    if (!def) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent(
        `Unknown entity type: ${entityType}. Valid: ${ENTITY_TYPES.map(d => d.key).join(', ')}`
      ));
    }

    // Users cannot be purged (too destructive)
    if (!def.purgeable) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent(
        `Purging "${def.label}" is not allowed. This would destroy user accounts.`
      ));
    }

    // Confirmation must match entity type name
    if (confirm !== entityType) {
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent(
        `Confirmation text must be exactly "${entityType}" to proceed with purge.`
      ));
    }

    try {
      const table = def.table;
      const countBefore = await countTable(table);

      // Delete all rows from the table
      await pool.query(`DELETE FROM ${table}`);

      const html = `
        <h1>🗑️ Purge Complete</h1>
        <p class="muted">All data for entity type <strong>${def.icon} ${escapeHtml(def.label)}</strong> has been deleted.</p>

        <div class="card" style="margin-bottom:16px;border:1px solid var(--err)">
          <h3 style="margin-top:0;color:var(--err)">Purge Details</h3>
<div class="table-wrap">
          <table>
            <tr><td class="muted">Entity Type</td><td>${def.icon} ${escapeHtml(def.label)}</td></tr>
            <tr><td class="muted">Table</td><td><code>${escapeHtml(table)}</code></td></tr>
            <tr><td class="muted">Records Deleted</td><td><strong style="color:var(--err)">${countBefore.toLocaleString()}</strong></td></tr>
            <tr><td class="muted">Executed At</td><td>${escapeHtml(new Date().toISOString())}</td></tr>
          </table>
</div>
        </div>

        <p>
          <a class="btn secondary" href="/admin/panel/import">📥 Import Data</a>
          <a class="btn secondary" href="/admin/panel/export">📤 Export Data</a>
          <a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a>
        </p>
      `;

      return reply.type('text/html').send(await adminShell('Purge Complete', html, req));
    } catch (err: any) {
      console.error('[purge]', err);
      return reply.redirect('/admin/panel/import?error=' + encodeURIComponent('Purge failed — check server logs'));
    }
  });

  // =====================================================================
  // Purge form page (embedded in import dashboard via a details element)
  // The actual purge route is above — this is just a helper to render the
  // dangerous action form inline. We add it as a GET route so admins can
  // access it directly.
  // =====================================================================
  app.get('/admin/panel/import/purge', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const purgeableEntities = ENTITY_TYPES.filter(d => d.purgeable);
    // Flash message from redirect
    const purgeQuery = req.query as Record<string, string | undefined>;
    const purgeFlashType = (purgeQuery.error ? 'err' : purgeQuery.flash_type) as 'ok' | 'err' | 'warn' | undefined;
    const purgeFlashText = purgeQuery.error || purgeQuery.flash_text;
    const flash = (purgeFlashType && purgeFlashText) ? flashMessage(purgeFlashType, purgeFlashText) : '';

    const purgeForms = purgeableEntities.map(def => `
      <div style="margin-bottom:12px;padding:12px;border:1px solid var(--err);border-radius:6px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <strong>${def.icon} ${escapeHtml(def.label)}</strong>
            <span class="muted">(table: <code>${escapeHtml(def.table)}</code>)</span>
          </div>
          <form method="POST" action="/admin/panel/import/purge" style="display:flex;align-items:center;gap:8px" onsubmit="return confirm('⚠️ LAST CHANCE: Type the entity name exactly to confirm. This will DELETE ALL ${escapeHtml(def.label)} records!')">
            <input type="hidden" name="entityType" value="${def.key}">
            <label style="font-size:0.85em" for="purge-confirm-${def.key}">Type <code>${def.key}</code> to confirm:</label>
            <input type="text" id="purge-confirm-${def.key}" name="confirm" placeholder="${def.key}" required style="width:120px;font-size:0.85em">
            <button type="submit" class="danger" style="font-size:0.85em">🗑️ Purge All ${escapeHtml(def.label)}</button>
          </form>
        </div>
      </div>
    `).join('');

    const html = `
      <h1>🗑️ Purge Data</h1>
      <p class="muted">Permanently delete ALL records for an entity type. This cannot be undone.</p>

      ${flash ? `<div class="card" style="margin-bottom:16px;background:#4a1a1a;border:1px solid var(--err)">${flash}</div>` : ''}

      <div class="card" style="margin-bottom:16px;border:2px solid var(--err);background:#2a1a1a">
        <h3 style="margin-top:0;color:var(--err)">⛔ Danger Zone</h3>
        <p>These operations are <strong>irreversible</strong>. All records in the selected table will be deleted.</p>
        <p><strong>Users and Minds cannot be purged</strong> — that would destroy account data. Use individual user deletion from the <a href="/admin/panel/users">User Management</a> page instead.</p>
      </div>

      ${purgeForms}

      <p style="margin-top:16px">
        <a class="btn secondary" href="/admin/panel/import">← Back to Import</a>
        <a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a>
      </p>
    `;

    return reply.type('text/html').send(await adminShell('Purge Data', html, req));
  });
}
