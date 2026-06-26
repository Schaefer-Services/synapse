/**
 * SQLite test adapter — provides a pg.Pool-compatible interface backed by better-sqlite3.
 *
 * This allows tests to run without a PostgreSQL server by translating PostgreSQL SQL
 * dialect to SQLite-compatible SQL on the fly.
 *
 * Usage in db/index.ts:
 *   if (process.env.NODE_ENV === 'test' && process.env.DB_PATH) {
 *     const { createTestPool } = await import('./sqlite-test-adapter.js');
 *     pool = createTestPool(process.env.DB_PATH);
 *   }
 */

import Database from 'better-sqlite3';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TestPoolResult {
  rows: any[];
  rowCount: number | undefined;
}

export interface TestPool {
  query(sql: string, params?: any[]): Promise<TestPoolResult>;
  end(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Exported factory
// ---------------------------------------------------------------------------

export function createTestPool(dbPath: string): TestPool {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -64000');
  db.pragma('mmap_size = 268435456');

  return {
    async query(sql: string, params: any[] = []): Promise<TestPoolResult> {
      const trimmed = sql.trim();
      const trimmedUpper = trimmed.replace(/\s+/g, ' ').toUpperCase();

      // --- Transaction commands ---
      if (
        trimmedUpper === 'BEGIN' ||
        trimmedUpper === 'COMMIT' ||
        trimmedUpper === 'ROLLBACK'
      ) {
        db.exec(trimmed);
        return { rows: [], rowCount: undefined };
      }

      // --- Handle RETURNING clause (not natively supported by SQLite) ---
      const returningResult = handleReturning(db, trimmed, params);
      if (returningResult !== null) return returningResult;

      // --- Translate PostgreSQL → SQLite ---
      const translated = translateSql(trimmed);

      // --- Split into individual statements ---
      const statements = splitStatements(translated);

      // Filter out statements that should be skipped
      const executable = statements.filter(
        (s) => s.trim().length > 0 && !isSkipStatement(s.trim()),
      );

      if (executable.length === 0) {
        return { rows: [], rowCount: undefined };
      }

      // Multi-statement DDL (no params) — execute all via db.exec
      if (params.length === 0) {
        const combined = executable.join(';\n');
        try {
          db.exec(combined);
        } catch {
          // Fallback: execute one-by-one so a single failure doesn't abort the rest
          for (const stmt of executable) {
            try {
              db.exec(stmt);
            } catch (stmtErr: any) {
              console.warn(
                '[sqlite-test-adapter] Skipping failed statement:',
                stmtErr.message?.substring(0, 120),
              );
            }
          }
        }
        return { rows: [], rowCount: undefined };
      }

      // Single (or last) statement with params
      return executeSingle(db, executable[executable.length - 1], params);
    },

    async end(): Promise<void> {
      db.close();
    },
  };
}

// ---------------------------------------------------------------------------
// SQL translation (PostgreSQL → SQLite)
// ---------------------------------------------------------------------------

function translateSql(sql: string): string {
  let s = sql;

  // ---- Remove PostgreSQL-only constructs (whole statements) ----

  // Dollar-quoted function / trigger bodies
  s = s.replace(/\$\w*\$[\s\S]*?\$\w*\$/g, '');

  // CREATE [OR REPLACE] FUNCTION ... ;
  s = s.replace(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+[\s\S]*?;/gi, '');

  // DROP TRIGGER ... ;
  s = s.replace(/DROP\s+TRIGGER\s+[\s\S]*?;/gi, '');

  // CREATE TRIGGER ... ;  (PG-style triggers — SQLite has its own syntax)
  s = s.replace(/CREATE\s+TRIGGER\s+[\s\S]*?;/gi, '');

  // CREATE EXTENSION IF NOT EXISTS ... ;
  s = s.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+[\s\S]*?;/gi, '');
  s = s.replace(/CREATE\s+EXTENSION\s+[\s\S]*?;/gi, '');

  // COMMENT ON ... ;
  s = s.replace(/COMMENT\s+ON\s+[\s\S]*?;/gi, '');

  // SET session_parameter = value ;  (PG session params)
  s = s.replace(/^SET\s+[^\n;]+;?\s*$/gim, '');

  // ---- Dialect translations (order matters for some) ----

  // CREATE INDEX ... CONCURRENTLY → CREATE INDEX ...
  s = s.replace(
    /CREATE\s+INDEX\s+(IF\s+NOT\s+EXISTS\s+)?(\w+)\s+CONCURRENTLY/gi,
    'CREATE INDEX $1$2',
  );

  // USING gin(column) → (column)  (preserve column list for the index)
  s = s.replace(/USING\s+gin\s*\(([^)]+)\)/gi, '($1)');

  // EXTRACT(EPOCH FROM NOW()) → (unixepoch())  — must come before general EXTRACT
  s = s.replace(
    /EXTRACT\s*\(\s*EPOCH\s+FROM\s+NOW\(\s*\)\s*\)/gi,
    '(unixepoch())',
  );

  // EXTRACT(EPOCH FROM column) → column
  s = s.replace(
    /EXTRACT\s*\(\s*EPOCH\s+FROM\s+([\w.]+)\s*\)/gi,
    '$1',
  );

  // NOW() → (unixepoch())
  s = s.replace(/\bNOW\(\s*\)/gi, '(unixepoch())');

  // Remove PostgreSQL type casts  (::bigint, ::jsonb, ::text, etc.)
  s = s.replace(/::\w+/g, '');

  // Data-type translations
  s = s.replace(/\bBIGSERIAL\b/gi, 'INTEGER');
  s = s.replace(/\bSERIAL\b/gi, 'INTEGER');
  s = s.replace(/\bBIGINT\b/gi, 'INTEGER');
  s = s.replace(/\bTIMESTAMP\b/gi, 'INTEGER');
  s = s.replace(/\bBOOLEAN\b/gi, 'INTEGER');
  s = s.replace(/TEXT\s*\[\]\s*\[\]/gi, 'TEXT'); // TEXT[][] → TEXT
  s = s.replace(/\bJSONB\b/gi, 'TEXT');
  s = s.replace(/\bBYTEA\b/gi, 'BLOB');

  // TRUE / FALSE → 1 / 0  (whole-word only)
  s = s.replace(/\bTRUE\b/gi, '1');
  s = s.replace(/\bFALSE\b/gi, '0');

  // ILIKE → LIKE  (SQLite LIKE is already case-insensitive for ASCII)
  s = s.replace(/\bILIKE\b/gi, 'LIKE');

  // ALTER TABLE ... ALTER COLUMN col SET DEFAULT val
  //   → ALTER TABLE ... ALTER COLUMN col DEFAULT val  (drop the SET keyword)
  s = s.replace(
    /(ALTER\s+TABLE\s+\w+\s+ALTER\s+COLUMN\s+\w+)\s+SET\s+DEFAULT/gi,
    '$1 DEFAULT',
  );

  // search_vector @@ plainto_tsquery('english', $N)
  //   → EXISTS (SELECT 1 FROM memories_fts _fts WHERE _fts.rowid = m.rowid AND _fts MATCH ?)
  // This replaces the $N with ? directly so the total placeholder count stays
  // the same (the ts_rank replacement below removes the duplicate $N).
  s = s.replace(
    /(\w+\.)?search_vector\s*@@\s*plainto_tsquery\s*\(\s*'english'\s*,\s*\$(\d+)\s*\)/gi,
    'EXISTS (SELECT 1 FROM memories_fts _fts WHERE _fts.rowid = m.rowid AND _fts MATCH ?)',
  );

  // ts_rank(m.search_vector, plainto_tsquery('english', $N)) → 0
  // Removes the duplicate $N reference so the total ? count balances.
  s = s.replace(
    /ts_rank\s*\(\s*\w+\.?search_vector\s*,\s*plainto_tsquery\s*\(\s*'english'\s*,\s*\$\d+\s*\)\s*\)/gi,
    '0',
  );

  // SELECT ... FOR UPDATE → SELECT ...  (drop FOR UPDATE)
  s = s.replace(/\bFOR\s+UPDATE\b/gi, '');

  // ---- Parameter placeholder translation ($N → ?) ----
  // Must be LAST among the text transformations.
  // Replace from highest param number down so $10 is handled before $1.
  const paramRefs = [...s.matchAll(/\$(\d+)/g)];
  if (paramRefs.length > 0) {
    const maxParam = Math.max(...paramRefs.map((m) => parseInt(m[1], 10)));
    for (let i = maxParam; i >= 1; i--) {
      s = s.replace(new RegExp(`\\$${i}(?!\\d)`, 'g'), '?');
    }
  }

  return s;
}

// ---------------------------------------------------------------------------
// Statement splitting
// ---------------------------------------------------------------------------

/**
 * Split SQL text on `;` while respecting single-quoted strings.
 * Dollar-quoted blocks should already have been removed by translateSql.
 */
function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inString = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];

    if (ch === "'" && !inString) {
      inString = true;
      current += ch;
      i++;
    } else if (ch === "'" && inString) {
      // Escaped quote ('')
      if (i + 1 < sql.length && sql[i + 1] === "'") {
        current += "''";
        i += 2;
      } else {
        inString = false;
        current += ch;
        i++;
      }
    } else if (ch === ';' && !inString) {
      statements.push(current);
      current = '';
      i++;
    } else {
      current += ch;
      i++;
    }
  }

  if (current.trim()) {
    statements.push(current);
  }

  return statements;
}

// ---------------------------------------------------------------------------
// Statement filtering
// ---------------------------------------------------------------------------

function isSkipStatement(sql: string): boolean {
  const upper = sql.trim().toUpperCase().replace(/\s+/g, ' ');
  return (
    upper.startsWith('CREATE EXTENSION') ||
    upper.startsWith('COMMENT ON') ||
    upper.startsWith('SET ') ||
    upper.includes('PG_TRGM') ||
    upper.length === 0
  );
}

// ---------------------------------------------------------------------------
// RETURNING clause handling
// ---------------------------------------------------------------------------

/**
 * Detect and handle SQL with a RETURNING clause.
 * Returns null if no RETURNING clause is present (caller should proceed normally).
 */
function handleReturning(
  db: Database.Database,
  sql: string,
  params: any[],
): TestPoolResult | null {
  // Match RETURNING at the end of the statement (case-insensitive, multiline)
  const returningMatch = sql.match(/\bRETURNING\s+(.+?)\s*$/is);
  if (!returningMatch) return null;

  const baseSql = sql.substring(0, returningMatch.index!).trim();
  const returningCols = returningMatch[1].trim();

  const sqliteParams = serializeParams(params);
  const translatedBase = translateSql(baseSql);

  // Execute the base statement (INSERT / UPDATE / DELETE) without RETURNING
  const runResult = db.prepare(translatedBase).run(...sqliteParams);

  // --- INSERT ... RETURNING ---
  if (/^\s*INSERT\b/i.test(baseSql)) {
    if (returningCols === 'id') {
      // Common pattern: INSERT ... RETURNING id
      return { rows: [{ id: runResult.lastInsertRowid }], rowCount: 1 };
    }

    if (returningCols === '*') {
      const tableMatch = baseSql.match(/\bINTO\s+(\w+)/i);
      if (tableMatch) {
        const row = db
          .prepare(`SELECT * FROM ${tableMatch[1]} WHERE rowid = ?`)
          .get(runResult.lastInsertRowid);
        return { rows: row ? [row] : [], rowCount: 1 };
      }
    }

    // Generic fallback — cannot determine returned columns
    return { rows: [], rowCount: 1 };
  }

  // --- UPDATE ... RETURNING * ---
  if (/^\s*UPDATE\b/i.test(baseSql)) {
    if (returningCols === '*') {
      const tableMatch = baseSql.match(/\bUPDATE\s+(\w+)/i);
      const whereMatch = baseSql.match(/\bWHERE\s+(.+)$/is);
      if (tableMatch && whereMatch) {
        const table = tableMatch[1];
        const whereClause = whereMatch[1].trim();

        // Extract the $N refs from the WHERE clause and build the correct
        // param subset (they may not be the first N params).
        const whereParamRefs = [...whereClause.matchAll(/\$(\d+)/g)];
        const whereParams = whereParamRefs.map(
          (m) => sqliteParams[parseInt(m[1], 10) - 1],
        );
        const translatedWhere = translateSql(whereClause);

        const selectSql = `SELECT * FROM ${table} WHERE ${translatedWhere}`;
        const rows = db.prepare(selectSql).all(...whereParams);
        return { rows, rowCount: runResult.changes };
      }
    }
    return { rows: [], rowCount: runResult.changes };
  }

  // --- DELETE ... RETURNING (fallback) ---
  return { rows: [], rowCount: runResult.changes };
}

// ---------------------------------------------------------------------------
// Single-statement execution
// ---------------------------------------------------------------------------

function executeSingle(
  db: Database.Database,
  sql: string,
  params: any[],
): TestPoolResult {
  const sqliteParams = serializeParams(params);
  const upperSql = sql.trim().toUpperCase().replace(/\s+/g, ' ');

  // PRAGMA statements
  if (upperSql.startsWith('PRAGMA')) {
    db.exec(sql);
    return { rows: [], rowCount: undefined };
  }

  // SELECT / CTE / VALUES — returns rows
  if (
    upperSql.startsWith('SELECT') ||
    upperSql.startsWith('WITH') ||
    upperSql.startsWith('VALUES')
  ) {
    const rows = db.prepare(sql).all(...sqliteParams) as Record<string, any>[];
    return { rows: rows.map(parseRow), rowCount: undefined };
  }

  // INSERT / UPDATE / DELETE / DDL
  try {
    const result = db.prepare(sql).run(...sqliteParams);
    return { rows: [], rowCount: result.changes };
  } catch {
    // May be DDL that better-sqlite3 handles via exec instead of prepare().run()
    db.exec(sql);
    return { rows: [], rowCount: undefined };
  }
}

// ---------------------------------------------------------------------------
// Param serialization / row parsing
// ---------------------------------------------------------------------------

/**
 * Serialize JS values for SQLite binding.
 * PostgreSQL's driver auto-serialises arrays/objects as JSONB;
 * we must do the same explicitly for SQLite TEXT columns.
 */
function serializeParams(params: any[]): any[] {
  return params.map((p) => {
    if (p === null || p === undefined) return p;
    if (typeof p === 'number' || typeof p === 'string') return p;
    if (Buffer.isBuffer(p)) return p;
    if (Array.isArray(p) || typeof p === 'object') return JSON.stringify(p);
    return p;
  });
}

/**
 * Parse result rows so that JSON-stored columns (JSONB in PG) are returned
 * as parsed JS objects/arrays — matching what pg returns for JSONB columns.
 */
function parseRow(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, val] of Object.entries(row)) {
    if (
      typeof val === 'string' &&
      val.length >= 2 &&
      (val[0] === '[' || val[0] === '{')
    ) {
      try {
        out[key] = JSON.parse(val);
        continue;
      } catch {
        // not valid JSON — fall through
      }
    }
    out[key] = val;
  }
  return out;
}