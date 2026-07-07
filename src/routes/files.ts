/**
 * Storage & Attachments Routes
 *
 * File upload/download/delete for memory attachments,
 * storage quota management, and memory-to-memory links.
 *
 * Auth: Mind Key OR JWT (dual auth via requireMindOrUser)
 * Files stored on disk at: /app/data/attachments/<userId>/<attachmentId>
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import {
  getStorageInfo, checkQuota, setStorageQuota, updateStorageUsage,
  recalculateStorageUsage, getGlobalStorageStats, listUserStorageStats,
  createAttachment, getAttachment, listAttachments, listUserAttachments,
  deleteAttachment, listAllAttachments, updateAttachment,
  createMemoryLink, getMemoryLinks, deleteMemoryLink,
  getMemoryById, listMinds,
} from '../db/index.js';
import { requireMindOrUser, requireUser, requireMind } from '../lib/auth.js';
import { detectLang } from '../lib/i18n.js';
import { writeFile, readFile, unlink, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const ATTACHMENTS_DIR = process.env.ATTACHMENTS_DIR || '/app/data/attachments';
const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200MB per file (hard cap)

const LinkSchema = z.object({
  target_memory_id: z.string().uuid(),
  link_type: z.enum(['related', 'contradicts', 'supersedes', 'references', 'extends']).default('related'),
  created_by: z.enum(['human', 'agent', 'system']).optional(),
});

export default async function (app: FastifyInstance) {

  // ===================================================================
  // STORAGE QUOTA
  // ===================================================================

  // GET /storage/info — Get current user's storage quota and usage
  app.get('/storage/info', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const info = await getStorageInfo(auth.userId);
    return {
      quota_bytes: parseInt(info.quota_bytes || '104857600'),
      used_bytes: parseInt(info.used_bytes || '0'),
      file_count: parseInt(info.file_count || '0'),
      remaining_bytes: parseInt(info.quota_bytes || '104857600') - parseInt(info.used_bytes || '0'),
      quota_mb: Math.round(parseInt(info.quota_bytes || '104857600') / 1024 / 1024),
      used_mb: Math.round(parseInt(info.used_bytes || '0') / 1024 / 1024),
    };
  });

  // ===================================================================
  // ATTACHMENTS — Upload, List, Download, Delete, Update
  // ===================================================================

  // POST /memory/:id/attachments — Upload file(s) to a memory
  // Multipart: fields = files[], description?, tags?
  app.post<{ Params: { id: string } }>('/memory/:id/attachments', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;

    const memoryId = req.params.id;
    const memory = await getMemoryById(memoryId);
    if (!memory) return reply.code(404).send({ error: 'memory_not_found' });

    // Verify ownership: memory's mind must belong to this user
    const { rows: mindRows } = await pool.query('SELECT user_id FROM minds WHERE id = $1', [memory.mind_id]);
    if (!mindRows[0] || mindRows[0].user_id !== auth.userId) {
      return reply.code(403).send({ error: 'forbidden', message: 'This memory does not belong to your account.' });
    }

    const files = (req as any).files();
    if (!files) return reply.code(400).send({ error: 'no_files', message: 'No files uploaded. Use multipart/form-data.' });

    const body = req.body as any;
    const description = body?.description || '';
    const tagsStr = body?.tags || '';
    const tags = tagsStr ? tagsStr.split(',').map((t: string) => t.trim()).filter(Boolean) : [];

    const results: any[] = [];
    for await (const file of files) {
      // Skip non-file parts (form fields like description, tags)
      if (file.type !== 'file' && !file.filename) continue;

      // Read the buffer FIRST so we know the actual file size
      // (MultipartFile in @fastify/multipart v9 has no fileSize property)
      const buffer = await file.toBuffer();
      const fileSize = buffer.length;

      if (fileSize > MAX_FILE_SIZE) {
        results.push({ filename: file.filename, error: 'file_too_large', max_size: MAX_FILE_SIZE });
        continue;
      }

      // Check quota with the actual size
      const quota = await checkQuota(auth.userId, fileSize);
      if (!quota.allowed) {
        results.push({ filename: file.filename, error: 'quota_exceeded', quota_remaining: quota.remaining, file_size: fileSize });
        continue;
      }

      // Store file on disk
      const attachmentId = randomUUID();
      const storedPath = join(auth.userId, attachmentId);
      const fullPath = join(ATTACHMENTS_DIR, storedPath);
      await mkdir(dirname(fullPath), { recursive: true });
      await writeFile(fullPath, buffer);

      // Save metadata
      const attachment = await createAttachment({
        memoryId,
        userId: auth.userId,
        filename: file.filename,
        storedPath,
        mimeType: file.mimetype || 'application/octet-stream',
        fileSize,
        description: description || undefined,
        tags,
      });

      results.push({
        id: attachment.id,
        filename: file.filename,
        size: fileSize,
        mime_type: file.mimetype,
        status: 'uploaded',
      });
    }

    // If no file parts were uploaded at all, return a clear error
    if (results.length === 0) {
      return reply.code(400).send({ error: 'no_files', message: 'No files uploaded. Use multipart/form-data with field name "files".' });
    }

    return reply.code(201).send({ uploaded: results.filter(r => r.status === 'uploaded').length, results });
  });

  // GET /memory/:id/attachments — List attachments for a memory
  app.get<{ Params: { id: string } }>('/memory/:id/attachments', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const attachments = await listAttachments(req.params.id);
    // Strip stored_path for security
    return {
      attachments: attachments.map(a => ({
        id: a.id,
        filename: a.filename,
        mime_type: a.mime_type,
        file_size: parseInt(a.file_size),
        description: a.description,
        tags: a.tags || [],
        created_at: a.created_at,
      })),
      count: attachments.length,
    };
  });

  // GET /attachments/:id/download — Download a file
  app.get<{ Params: { id: string } }>('/attachments/:id/download', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const attachment = await getAttachment(req.params.id);
    if (!attachment) return reply.code(404).send({ error: 'attachment_not_found' });
    if (attachment.user_id !== auth.userId) return reply.code(403).send({ error: 'forbidden' });

    const fullPath = join(ATTACHMENTS_DIR, attachment.stored_path);
    if (!existsSync(fullPath)) return reply.code(410).send({ error: 'file_missing', message: 'File was deleted from disk.' });

    const buffer = await readFile(fullPath);
    reply.header('Content-Type', attachment.mime_type);
    reply.header('Content-Disposition', `attachment; filename="${attachment.filename}"`);
    return reply.send(buffer);
  });

  // DELETE /attachments/:id — Delete an attachment
  app.delete<{ Params: { id: string } }>('/attachments/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const result = await deleteAttachment(req.params.id, auth.userId);
    if (!result.deleted) return reply.code(404).send({ error: 'attachment_not_found' });

    // Delete file from disk
    if (result.storedPath) {
      const fullPath = join(ATTACHMENTS_DIR, result.storedPath);
      try { await unlink(fullPath); } catch { /* file may already be deleted */ }
    }
    return { status: 'deleted', id: req.params.id };
  });

  // PATCH /attachments/:id — Update attachment metadata (description, tags)
  app.patch<{ Params: { id: string } }>('/attachments/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const body = req.body as any;
    const updated = await updateAttachment(req.params.id, auth.userId, {
      description: body?.description,
      tags: body?.tags,
    });
    if (!updated) return reply.code(404).send({ error: 'attachment_not_found' });
    return updated;
  });

  // GET /attachments — List ALL attachments for the current user
  app.get('/attachments', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const query = req.query as any;
    const attachments = await listUserAttachments(auth.userId, {
      limit: parseInt(query?.limit) || 100,
      offset: parseInt(query?.offset) || 0,
      sortBy: query?.sort,
    });
    const info = await getStorageInfo(auth.userId);
    return {
      attachments: attachments.map(a => ({
        id: a.id,
        memory_id: a.memory_id,
        filename: a.filename,
        mime_type: a.mime_type,
        file_size: parseInt(a.file_size),
        description: a.description,
        tags: a.tags || [],
        created_at: a.created_at,
      })),
      count: attachments.length,
      storage: {
        used_bytes: parseInt(info.used_bytes || '0'),
        quota_bytes: parseInt(info.quota_bytes || '104857600'),
        file_count: parseInt(info.file_count || '0'),
      },
    };
  });

  // ===================================================================
  // MEMORY LINKS
  // ===================================================================

  // POST /memory/:id/links — Create a link between memories
  app.post<{ Params: { id: string } }>('/memory/:id/links', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const parsed = LinkSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    const link = await createMemoryLink(req.params.id, parsed.data.target_memory_id, parsed.data.link_type, parsed.data.created_by);
    if (!link) return reply.code(409).send({ error: 'link_exists', message: 'This link already exists.' });
    return reply.code(201).send(link);
  });

  // GET /memory/:id/links — Get all links for a memory
  app.get<{ Params: { id: string } }>('/memory/:id/links', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const links = await getMemoryLinks(req.params.id);
    return links;
  });

  // DELETE /memory/links/:linkId — Delete a link
  app.delete<{ Params: { linkId: string } }>('/memory/links/:linkId', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const deleted = await deleteMemoryLink(req.params.linkId);
    if (!deleted) return reply.code(404).send({ error: 'link_not_found' });
    return { status: 'deleted', id: req.params.linkId };
  });

  // ===================================================================
  // STORAGE STATS (Admin)
  // ===================================================================

  // GET /storage/stats — Global storage statistics (admin only)
  app.get('/storage/stats', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const { rows: userRows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [(req as any).userId]);
    if (!userRows[0] || userRows[0].is_admin !== 1) return reply.code(403).send({ error: 'admin_required' });

    const [stats, userStats] = await Promise.all([getGlobalStorageStats(), listUserStorageStats()]);
    return { global: stats, users: userStats };
  });

  // POST /storage/quota/:userId — Set quota for a user (admin only)
  app.post<{ Params: { userId: string } }>('/storage/quota/:userId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const { rows: userRows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [(req as any).userId]);
    if (!userRows[0] || userRows[0].is_admin !== 1) return reply.code(403).send({ error: 'admin_required' });

    const body = req.body as any;
    const quotaBytes = parseInt(body?.quota_bytes);
    if (!quotaBytes || quotaBytes < 0) return reply.code(400).send({ error: 'invalid_quota' });

    await setStorageQuota(req.params.userId, quotaBytes);
    return { status: 'updated', user_id: req.params.userId, quota_bytes: quotaBytes };
  });

  // POST /storage/recalculate/:userId — Recalculate storage usage (admin)
  app.post<{ Params: { userId: string } }>('/storage/recalculate/:userId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const { rows: userRows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [(req as any).userId]);
    if (!userRows[0] || userRows[0].is_admin !== 1) return reply.code(403).send({ error: 'admin_required' });

    await recalculateStorageUsage(req.params.userId);
    const info = await getStorageInfo(req.params.userId);
    return { status: 'recalculated', ...info };
  });

  // GET /storage/admin/attachments — List ALL attachments across all users (admin)
  app.get('/storage/admin/attachments', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const { rows: userRows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [(req as any).userId]);
    if (!userRows[0] || userRows[0].is_admin !== 1) return reply.code(403).send({ error: 'admin_required' });

    const query = req.query as any;
    const attachments = await listAllAttachments({
      limit: parseInt(query?.limit) || 200,
      offset: parseInt(query?.offset) || 0,
      sortBy: query?.sort,
    });
    return {
      attachments: attachments.map(a => ({
        id: a.id,
        memory_id: a.memory_id,
        user_email: a.user_email,
        filename: a.filename,
        mime_type: a.mime_type,
        file_size: parseInt(a.file_size),
        description: a.description,
        tags: a.tags || [],
        created_at: a.created_at,
        memory_preview: a.memory_preview ? a.memory_preview.substring(0, 100) : null,
      })),
      count: attachments.length,
    };
  });
}
