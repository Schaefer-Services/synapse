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
import { pool } from '../db/index.js';
import { requireUser } from '../lib/auth.js';
import { randomUUID } from 'node:crypto';

// === Schema ===
// (The mind_shares table is created by schema-postgres.sql on startup, so
// the idempotent CREATE TABLE IF NOT EXISTS that lived here in the SQLite
// version is no longer needed.)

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
    const { rows: mindRows } = await pool.query('SELECT id, user_id FROM minds WHERE id = $1', [parsed.data.mind_id]);
    const mind = mindRows[0] as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });
    if (mind.user_id !== userId) {
      // Check if user has admin share
      const { rows: shareRows } = await pool.query(
        'SELECT acl FROM mind_shares WHERE mind_id = $1 AND shared_with_user_id = $2 AND acl = $3',
        [parsed.data.mind_id, userId, 'admin']
      );
      const share = shareRows[0] as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden', message: 'Only the mind owner or admin-share can share.' });
      }
    }

    // Find target user by email
    const { rows: targetRows } = await pool.query(
      'SELECT id, email, display_name FROM users WHERE email = $1',
      [parsed.data.user_email.toLowerCase()]
    );
    const targetUser = targetRows[0] as any;
    if (!targetUser) {
      return reply.code(404).send({ error: 'user_not_found', message: 'No user with that email.' });
    }

    if (targetUser.id === mind.user_id) {
      return reply.code(400).send({ error: 'cannot_share_with_owner' });
    }

    // Upsert share
    const now = Math.floor(Date.now() / 1000);
    const shareId = randomUUID();
    try {
      await pool.query(
        'INSERT INTO mind_shares (id, mind_id, shared_with_user_id, acl, shared_by, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT(mind_id, shared_with_user_id) DO UPDATE SET acl = EXCLUDED.acl',
        [shareId, parsed.data.mind_id, targetUser.id, parsed.data.acl, userId, now]
      );
    } catch (e: any) {
      return reply.code(500).send({ error: 'share_failed', message: process.env.NODE_ENV === 'test' ? e.message : 'Database error.' });
    }

    // F2-2: On CONFLICT DO UPDATE, the DB keeps the original row ID, not the
    // new randomUUID we passed. Read back the actual ID so the response is
    // consistent and callers can reference the share (e.g. for DELETE/PUT).
    const { rows: insertedRows } = await pool.query(
      'SELECT id FROM mind_shares WHERE mind_id = $1 AND shared_with_user_id = $2',
      [parsed.data.mind_id, targetUser.id]
    );
    const actualShareId = (insertedRows[0] as any)?.id || shareId;

    return reply.code(201).send({
      status: 'shared',
      id: actualShareId,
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

    const { rows: mindRows } = await pool.query('SELECT id, user_id, name FROM minds WHERE id = $1', [req.params.id]);
    const mind = mindRows[0] as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    // Owner or any share can view
    const isOwner = mind.user_id === userId;
    const { rows: shareRows } = await pool.query(
      'SELECT acl FROM mind_shares WHERE mind_id = $1 AND shared_with_user_id = $2',
      [req.params.id, userId]
    );
    const share = shareRows[0] as any;
    if (!isOwner && !share) {
      return reply.code(403).send({ error: 'forbidden' });
    }

    const { rows: shares } = await pool.query(
      `SELECT ms.id, ms.acl, ms.created_at,
             u.id as user_id, u.email, u.display_name,
             owner.id as shared_by_id, owner.email as shared_by_email
      FROM mind_shares ms
      JOIN users u ON ms.shared_with_user_id = u.id
      JOIN users owner ON ms.shared_by = owner.id
      WHERE ms.mind_id = $1
      ORDER BY ms.created_at DESC`,
      [req.params.id]
    );

    return {
      mind: { id: mind.id, name: mind.name, owner_id: mind.user_id },
      shares: shares.map((s: any) => ({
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

    const { rows: mindRows } = await pool.query('SELECT id, user_id FROM minds WHERE id = $1', [req.params.id]);
    const mind = mindRows[0] as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    if (mind.user_id !== userId) {
      const { rows: shareRows } = await pool.query(
        'SELECT acl FROM mind_shares WHERE mind_id = $1 AND shared_with_user_id = $2 AND acl = $3',
        [req.params.id, userId, 'admin']
      );
      const share = shareRows[0] as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden' });
      }
    }

    const result = await pool.query(
      'UPDATE mind_shares SET acl = $1 WHERE id = $2 AND mind_id = $3',
      [parsed.data.acl, req.params.shareId, req.params.id]
    );
    if (result.rowCount === 0) return reply.code(404).send({ error: 'share_not_found' });

    return { status: 'updated', id: req.params.shareId, acl: parsed.data.acl };
  });

  // DELETE /minds/:id/shares/:shareId — remove share
  app.delete<{ Params: { id: string; shareId: string } }>('/minds/:id/shares/:shareId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const { rows: mindRows } = await pool.query('SELECT id, user_id FROM minds WHERE id = $1', [req.params.id]);
    const mind = mindRows[0] as any;
    if (!mind) return reply.code(404).send({ error: 'mind_not_found' });

    if (mind.user_id !== userId) {
      const { rows: shareRows } = await pool.query(
        'SELECT acl FROM mind_shares WHERE mind_id = $1 AND shared_with_user_id = $2 AND acl = $3',
        [req.params.id, userId, 'admin']
      );
      const share = shareRows[0] as any;
      if (!share) {
        return reply.code(403).send({ error: 'forbidden' });
      }
    }

    const result = await pool.query(
      'DELETE FROM mind_shares WHERE id = $1 AND mind_id = $2',
      [req.params.shareId, req.params.id]
    );
    if (result.rowCount === 0) return reply.code(404).send({ error: 'share_not_found' });

    return { status: 'revoked', id: req.params.shareId };
  });

  // GET /minds/shared — list all minds shared WITH the current user
  app.get('/minds/shared', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const { rows: shared } = await pool.query(
      `SELECT m.id, m.name, m.description, m.created_at,
             ms.acl, ms.created_at as shared_at,
             u.id as owner_id, u.email as owner_email, u.display_name as owner_name
      FROM mind_shares ms
      JOIN minds m ON ms.mind_id = m.id
      JOIN users u ON m.user_id = u.id
      WHERE ms.shared_with_user_id = $1
      ORDER BY ms.created_at DESC`,
      [userId]
    );

    return {
      shared_minds: shared.map((s: any) => ({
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
