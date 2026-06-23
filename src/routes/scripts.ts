/**
 * Agent Script Storage — persistent script store, shared across all minds of a user.
 *
 * Agents can store scripts here that survive container resets (e.g. the Z.ai
 * agent container gets recycled every ~24h, losing /tmp and /home/z contents).
 *
 * Scripts are stored per USER (not per mind), so all minds of a user share
 * the same script library. This allows different LLM agents (super-z, claude,
 * chatgpt) to benefit from each other's scripts.
 *
 * Usage:
 *   POST   /script             — store/update a script {name, content, description?, language?}
 *   GET    /script/:name       — fetch script content as text/plain (curl | bash ready)
 *   GET    /script/:name/info  — script metadata (without content)
 *   GET    /scripts            — list all scripts (JSON)
 *   DELETE /script/:name       — delete a script
 *
 * Auth: Mind Key (Bearer token or ?key=) OR JWT cookie (admin UI).
 *       Both resolve to a user_id, scripts are stored per user.
 */
import type { FastifyInstance } from 'fastify';
import { requireMindOrUser } from '../lib/auth.js';
import db from '../db/index.js';

const MAX_SCRIPT_SIZE = 1024 * 1024; // 1 MB
const VALID_LANGUAGES = new Set(['bash', 'python', 'text']);

export default async function scriptRoutes(app: FastifyInstance) {
  // POST /script — store or update a script (upsert by name)
  app.post('/script', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const userId = auth.userId;
    const body = req.body as any;

    if (!body?.name || typeof body.name !== 'string') {
      return reply.code(400).send({ error: 'missing_name', message: 'name is required (string)' });
    }
    if (!body?.content || typeof body.content !== 'string') {
      return reply.code(400).send({ error: 'missing_content', message: 'content is required (string)' });
    }
    if (body.content.length > MAX_SCRIPT_SIZE) {
      return reply.code(413).send({ error: 'too_large', message: `Script exceeds ${MAX_SCRIPT_SIZE} bytes` });
    }

    // Validate name (alphanumeric + dash + underscore + dot)
    const name = body.name.trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.length > 128) {
      return reply.code(400).send({ error: 'invalid_name', message: 'name must match [a-zA-Z0-9._-] and be ≤128 chars' });
    }

    const language = body.language && VALID_LANGUAGES.has(body.language) ? body.language : 'bash';
    const description = body.description ? String(body.description).slice(0, 1024) : null;
    const now = Math.floor(Date.now() / 1000);

    // Upsert (preserve created_at on update)
    const existing = db.prepare('SELECT id FROM agent_scripts WHERE user_id = ? AND name = ?').get(userId, name) as any;
    if (existing) {
      db.prepare(
        'UPDATE agent_scripts SET content = ?, description = ?, language = ?, updated_at = ? WHERE id = ?'
      ).run(body.content, description, language, now, existing.id);
      return { status: 'updated', name, language, size: body.content.length };
    } else {
      db.prepare(
        'INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(userId, name, body.content, description, language, now, now);
      return { status: 'created', name, language, size: body.content.length };
    }
  });

  // GET /script/:name — fetch script content as text/plain
  // Designed for `curl -s .../script/worker.sh | bash`
  app.get<{ Params: { name: string } }>('/script/:name', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const userId = auth.userId;
    const name = req.params.name;

    const script = db.prepare(
      'SELECT content, language, updated_at FROM agent_scripts WHERE user_id = ? AND name = ?'
    ).get(userId, name) as any;

    if (!script) {
      return reply.code(404).send({ error: 'not_found', message: `No script named '${name}'` });
    }

    // Return as text/plain so curl | bash works directly
    const contentType = script.language === 'python' ? 'text/x-python' : 'text/x-shellscript';
    reply.header('Content-Type', `${contentType}; charset=utf-8`);
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Script-Name', name);
    reply.header('X-Script-Language', script.language);
    reply.header('X-Script-Updated', script.updated_at);
    return reply.send(script.content);
  });

  // GET /scripts — list all scripts (JSON)
  app.get('/scripts', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const userId = auth.userId;

    const scripts = db.prepare(
      `SELECT name, description, language, length(content) as size,
              created_at, updated_at
       FROM agent_scripts WHERE user_id = ?
       ORDER BY name`
    ).all(userId);

    return { scripts, count: scripts.length };
  });

  // DELETE /script/:name — delete a script
  app.delete<{ Params: { name: string } }>('/script/:name', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const userId = auth.userId;
    const name = req.params.name;

    const result = db.prepare(
      'DELETE FROM agent_scripts WHERE user_id = ? AND name = ?'
    ).run(userId, name);

    if (result.changes === 0) {
      return reply.code(404).send({ error: 'not_found', message: `No script named '${name}'` });
    }
    return { status: 'deleted', name };
  });

  // GET /script/:name/info — script metadata (without content)
  app.get<{ Params: { name: string } }>('/script/:name/info', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const userId = auth.userId;
    const name = req.params.name;

    const script = db.prepare(
      `SELECT name, description, language, length(content) as size,
              created_at, updated_at
       FROM agent_scripts WHERE user_id = ? AND name = ?`
    ).get(userId, name) as any;

    if (!script) {
      return reply.code(404).send({ error: 'not_found', message: `No script named '${name}'` });
    }
    return script;
  });
}
