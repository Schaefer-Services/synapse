/**
 * Multi-Agent Sharing — share Minds between users.
 *
 * Allows multiple Synapse users to access the same Mind. Useful for:
 *   - Team knowledge bases (shared project context)
 *   - Cross-LLM collaboration (Claude + GPT share one mind)
 *   - Hierarchical access (admin reads all minds)
 *
 * ACL model: read, write, admin
 *   - read: can list memories, search, recall
 *   - write: can also store, update, delete memories, use chat
 *   - admin: can also manage webhooks, scripts, add/remove other members
 *
 * The Mind owner always has admin rights and cannot be removed.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import db from '../db/index.js';
import { requireUser } from '../lib/auth.js';

// === Schema ===
db.exec(`
  CREATE TABLE IF NOT EXISTS mind_shares (
    id           TEXT PRIMARY KEY,
    mind_id      TEXT NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
    shared_with_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    acl          TEXT NOT NULL DEFAULT 'read',  -- read | write | admin
    shared_by    TEXT NOT NULL REFERENCES users(id),
    created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(mind_id, shared_with_user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_shares_mind ON mind_shares(mind_id);
  CREATE INDEX IF NOT EXISTS idx_shares_user ON mind_shares(shared_with_user_id);
`);

const ShareSchema = z.object({
  mind_id: z.string().uuid(),
  user_email: z.string().email(),
  acl: z.enum(['read', 'write', 'admin']).default('read'),
});

const UpdateShareSchema = z.object({
  acl: z.enum(['read', 'write', 'admin']),
});

export default async function sharingRoutes(app: FastifyInstance) {
  // POST /minds/:id/share — share a mind with another user (by email)
  app.post<{ Params: { id: string } }>('/minds/:id/share', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const body = (req.body || {}) as { user_email?: string; acl?: 'read' | 'write' | 'admin' };
    const parsed = ShareSchema.safeParse({
      mind_id: req.params.id,
      user_email: body.user_email,
      acl: body.acl || 'read',
    });
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    // Verify the mind belongs to the current user
    const mind = db.prepare('SELECT id, user_id FROM minds WHERE id = ?').get(parsed.data.mind_id) as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });
    if (mind.user_id !== userId) {
      // Check if user has admin share
      const share = db.prepare(
        'SELECT acl FROM mind_shares WHERE mind_id = ? AND shared_with_user_id = ? AND acl = ?',
      ).get(parsed.data.mind_id, userId, 'admin') as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden', message: 'Only the mind owner or admin-share can share.' });
      }
    }

    // Find target user by email
    const targetUser = db.prepare('SELECT id, email, display_name FROM users WHERE email = ?')
      .get(parsed.data.user_email.toLowerCase()) as any;
    if (!targetUser) {
      return reply.code(404).send({ error: 'user_not_found', message: 'No user with that email.' });
    }

    if (targetUser.id === mind.user_id) {
      return reply.code(400).send({ error: 'cannot_share_with_owner' });
    }

    // Upsert share
    const now = Math.floor(Date.now() / 1000);
    const shareId = require('node:crypto').randomUUID();
    try {
      db.prepare(
        'INSERT INTO mind_shares (id, mind_id, shared_with_user_id, acl, shared_by, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(mind_id, shared_with_user_id) DO UPDATE SET acl = excluded.acl',
      ).run(shareId, parsed.data.mind_id, targetUser.id, parsed.data.acl, userId, now);
    } catch (e: any) {
      return reply.code(500).send({ error: 'share_failed', message: e.message });
    }

    return reply.code(201).send({
      status: 'shared',
      mind_id: parsed.data.mind_id,
      shared_with: {
        user_id: targetUser.id,
        email: targetUser.email,
        display_name: targetUser.display_name,
      },
      acl: parsed.data.acl,
      shared_by: userId,
    });
  });

  // GET /minds/:id/shares — list all shares for a mind
  app.get<{ Params: { id: string } }>('/minds/:id/shares', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const mind = db.prepare('SELECT id, user_id, name FROM minds WHERE id = ?').get(req.params.id) as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    // Owner or any share can view
    const isOwner = mind.user_id === userId;
    const share = db.prepare(
      'SELECT acl FROM mind_shares WHERE mind_id = ? AND shared_with_user_id = ?',
    ).get(req.params.id, userId) as any;
    if (!isOwner && !share) {
      return reply.code(403).send({ error: 'forbidden' });
    }

    const shares = db.prepare(`
      SELECT ms.id, ms.acl, ms.created_at,
             u.id as user_id, u.email, u.display_name,
             owner.id as shared_by_id, owner.email as shared_by_email
      FROM mind_shares ms
      JOIN users u ON ms.shared_with_user_id = u.id
      JOIN users owner ON ms.shared_by = owner.id
      WHERE ms.mind_id = ?
      ORDER BY ms.created_at DESC
    `).all(req.params.id) as any[];

    return {
      mind: { id: mind.id, name: mind.name, owner_id: mind.user_id },
      shares: shares.map(s => ({
        id: s.id,
        user: {
          id: s.user_id,
          email: s.email,
          display_name: s.display_name,
        },
        acl: s.acl,
        shared_by: {
          id: s.shared_by_id,
          email: s.shared_by_email,
        },
        created_at: s.created_at,
      })),
      count: shares.length,
    };
  });

  // PUT /minds/:id/shares/:shareId — update ACL
  app.put<{ Params: { id: string; shareId: string } }>('/minds/:id/shares/:shareId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const parsed = UpdateShareSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const mind = db.prepare('SELECT id, user_id FROM minds WHERE id = ?').get(req.params.id) as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    if (mind.user_id !== userId) {
      const share = db.prepare(
        'SELECT acl FROM mind_shares WHERE mind_id = ? AND shared_with_user_id = ? AND acl = ?',
      ).get(req.params.id, userId, 'admin') as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden' });
      }
    }

    const result = db.prepare(
      'UPDATE mind_shares SET acl = ? WHERE id = ? AND mind_id = ?',
    ).run(parsed.data.acl, req.params.shareId, req.params.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'share_not_found' });

    return { status: 'updated', id: req.params.shareId, acl: parsed.data.acl };
  });

  // DELETE /minds/:id/shares/:shareId — remove share
  app.delete<{ Params: { id: string; shareId: string } }>('/minds/:id/shares/:shareId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const mind = db.prepare('SELECT id, user_id FROM minds WHERE id = ?').get(req.params.id) as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    if (mind.user_id !== userId) {
      const share = db.prepare(
        'SELECT acl FROM mind_shares WHERE mind_id = ? AND shared_with_user_id = ? AND acl = ?',
      ).get(req.params.id, userId, 'admin') as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden' });
      }
    }

    const result = db.prepare('DELETE FROM mind_shares WHERE id = ? AND mind_id = ?')
      .run(req.params.shareId, req.params.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'share_not_found' });

    return { status: 'revoked', id: req.params.shareId };
  });

  // GET /minds/shared — list all minds shared WITH the current user
  app.get('/minds/shared', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const shared = db.prepare(`
      SELECT m.id, m.name, m.description, m.created_at,
             ms.acl, ms.created_at as shared_at,
             u.id as owner_id, u.email as owner_email, u.display_name as owner_name
      FROM mind_shares ms
      JOIN minds m ON ms.mind_id = m.id
      JOIN users u ON m.user_id = u.id
      WHERE ms.shared_with_user_id = ?
      ORDER BY ms.created_at DESC
    `).all(userId) as any[];

    return {
      shared_minds: shared.map(s => ({
        id: s.id,
        name: s.name,
        description: s.description,
        created_at: s.created_at,
        acl: s.acl,
        shared_at: s.shared_at,
        owner: {
          id: s.owner_id,
          email: s.owner_email,
          display_name: s.owner_name,
        },
      })),
      count: shared.length,
    };
  });
}
