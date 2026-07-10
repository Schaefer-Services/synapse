/**
 * Projects Routes — Project management with memory/task linking.
 *
 * Endpoints:
 *   POST   /projects                        Create a project
 *   GET    /projects                        List projects (filter: status, priority, tag, archived)
 *   GET    /projects/stats                  Project statistics
 *   GET    /projects/:id                    Project details
 *   PUT    /projects/:id                    Update project
 *   DELETE /projects/:id                    Delete project
 *   POST   /projects/:id/memories           Link memory to project (body: {memory_id, ...})
 *   POST   /projects/:id/memories/bulk      Link multiple memories (body: {memory_ids: [...]})
 *   DELETE /projects/:id/memories/:memoryId Unlink memory
 *   GET    /projects/:id/memories           List memories linked to project
 *   POST   /projects/:id/tasks              Link task to project (body: {task_id})
 *   DELETE /projects/:id/tasks/:taskId      Unlink task
 *   GET    /projects/:id/tasks              List tasks linked to project
 *   POST   /projects/:id/auto-link          Auto-link memories by tag overlap
 *   GET    /memory/:id/projects             List projects linked to a memory
 *
 * Auth: Mind Key OR JWT (dual auth via requireMindOrUser)
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createProject, getProject, listProjects, updateProject, deleteProject,
  linkMemoryToProject, unlinkMemoryFromProject, listProjectMemories, listMemoryProjects,
  linkTaskToProject, unlinkTaskFromProject, listProjectTasks,
  autoLinkMemoriesByTag, getProjectStats,
} from '../db/index.js';
import { requireMindOrUser } from '../lib/auth.js';

const PROJECT_STATUSES = ['idea', 'planning', 'in_progress', 'paused', 'completed', 'archived', 'deprecated'] as const;
const PROJECT_PRIORITIES = ['low', 'normal', 'high', 'critical'] as const;

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().max(80).optional(),
  description: z.string().max(10000).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(PROJECT_PRIORITIES).optional(),
  repository_url: z.string().url().optional().or(z.literal('')),
  homepage_url: z.string().url().optional().or(z.literal('')),
  tags: z.array(z.string().max(100)).max(30).optional(),
  metadata: z.record(z.any()).optional(),
});

const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(10000).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  priority: z.enum(PROJECT_PRIORITIES).optional(),
  repository_url: z.string().url().optional().or(z.literal('')).or(z.null()),
  homepage_url: z.string().url().optional().or(z.literal('')).or(z.null()),
  tags: z.array(z.string().max(100)).max(30).optional(),
  metadata: z.record(z.any()).optional(),
});

export default async function (app: FastifyInstance) {

  // ===================================================================
  // PROJECT CRUD
  // ===================================================================

  // POST /projects — Create a project
  app.post('/projects', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const parsed = CreateProjectSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    try {
      const project = await createProject(auth.userId, parsed.data);
      return reply.code(201).send(project);
    } catch (err: any) {
      if (err?.code === '23505') return reply.code(409).send({ error: 'slug_taken', message: 'A project with this slug already exists.' });
      throw err;
    }
  });

  // GET /projects — List projects
  app.get('/projects', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const query = req.query as any;
    const projects = await listProjects(auth.userId, {
      status: query?.status,
      priority: query?.priority,
      tag: query?.tag,
      includeArchived: query?.archived === 'true' || query?.archived === '1',
      limit: parseInt(query?.limit) || 100,
      offset: parseInt(query?.offset) || 0,
    });
    return { projects, count: projects.length };
  });

  // GET /projects/stats — Project statistics
  app.get('/projects/stats', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const stats = await getProjectStats(auth.userId);
    return stats;
  });

  // GET /projects/:id — Project details (with memory + task counts)
  app.get<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    return project;
  });

  // PUT /projects/:id — Update project
  app.put<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const parsed = UpdateProjectSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    const updated = await updateProject(auth.userId, req.params.id, parsed.data);
    if (!updated) return reply.code(404).send({ error: 'project_not_found' });
    return updated;
  });

  // DELETE /projects/:id — Delete project (cascade removes links, NOT memories/tasks)
  app.delete<{ Params: { id: string } }>('/projects/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const deleted = await deleteProject(auth.userId, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'project_not_found' });
    return { status: 'deleted', id: req.params.id };
  });

  // ===================================================================
  // MEMORY ↔ PROJECT LINKING
  // ===================================================================

  // POST /projects/:id/memories — Link a single memory to project
  app.post<{ Params: { id: string } }>('/projects/:id/memories', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const body = req.body as any;
    if (!body?.memory_id) return reply.code(400).send({ error: 'missing_memory_id', message: 'Body must contain memory_id (string).' });
    const ok = await linkMemoryToProject(body.memory_id, req.params.id, auth.userId, body?.linked_by);
    if (!ok) return reply.code(404).send({ error: 'project_not_found', message: 'Project does not exist or does not belong to your account.' });
    return reply.code(201).send({ status: 'linked', project_id: req.params.id, memory_id: body.memory_id });
  });

  // POST /projects/:id/memories/bulk — Link multiple memories at once
  app.post<{ Params: { id: string } }>('/projects/:id/memories/bulk', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const body = req.body as any;
    if (!Array.isArray(body?.memory_ids) || body.memory_ids.length === 0) {
      return reply.code(400).send({ error: 'missing_memory_ids', message: 'Body must contain memory_ids array.' });
    }
    const results: any[] = [];
    for (const memId of body.memory_ids) {
      const ok = await linkMemoryToProject(memId, req.params.id, auth.userId, body?.linked_by || 'bulk');
      results.push({ memory_id: memId, linked: ok });
    }
    const linked = results.filter(r => r.linked).length;
    return reply.code(201).send({ status: 'bulk_linked', linked, total: results.length, results });
  });

  // DELETE /projects/:id/memories/:memoryId — Unlink memory from project
  app.delete<{ Params: { id: string; memoryId: string } }>('/projects/:id/memories/:memoryId', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    // Verify ownership of project
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    const ok = await unlinkMemoryFromProject(req.params.memoryId, req.params.id);
    if (!ok) return reply.code(404).send({ error: 'link_not_found' });
    return { status: 'unlinked', project_id: req.params.id, memory_id: req.params.memoryId };
  });

  // GET /projects/:id/memories — List memories linked to a project
  app.get<{ Params: { id: string } }>('/projects/:id/memories', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    const query = req.query as any;
    const memories = await listProjectMemories(req.params.id, {
      limit: parseInt(query?.limit) || 200,
      offset: parseInt(query?.offset) || 0,
      category: query?.category,
    });
    return { memories, count: memories.length };
  });

  // GET /memory/:id/projects — List projects linked to a memory
  app.get<{ Params: { id: string } }>('/memory/:id/projects', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const projects = await listMemoryProjects(req.params.id);
    return { projects, count: projects.length };
  });

  // ===================================================================
  // TASK ↔ PROJECT LINKING
  // ===================================================================

  // POST /projects/:id/tasks — Link a task to project
  app.post<{ Params: { id: string } }>('/projects/:id/tasks', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const body = req.body as any;
    if (!body?.task_id) return reply.code(400).send({ error: 'missing_task_id', message: 'Body must contain task_id (string).' });
    const ok = await linkTaskToProject(body.task_id, req.params.id, auth.userId, body?.linked_by);
    if (!ok) return reply.code(404).send({ error: 'project_not_found' });
    return reply.code(201).send({ status: 'linked', project_id: req.params.id, task_id: body.task_id });
  });

  // DELETE /projects/:id/tasks/:taskId — Unlink task
  app.delete<{ Params: { id: string; taskId: string } }>('/projects/:id/tasks/:taskId', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    const ok = await unlinkTaskFromProject(req.params.taskId, req.params.id);
    if (!ok) return reply.code(404).send({ error: 'link_not_found' });
    return { status: 'unlinked', project_id: req.params.id, task_id: req.params.taskId };
  });

  // GET /projects/:id/tasks — List tasks linked to a project
  app.get<{ Params: { id: string } }>('/projects/:id/tasks', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    const query = req.query as any;
    const tasks = await listProjectTasks(req.params.id, {
      status: query?.status,
      limit: parseInt(query?.limit) || 200,
    });
    return { tasks, count: tasks.length };
  });

  // ===================================================================
  // AUTO-LINK (match memories to projects by tag overlap)
  // ===================================================================

  // POST /projects/:id/auto-link — Auto-link memories that share tags with this project
  app.post<{ Params: { id: string } }>('/projects/:id/auto-link', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const project = await getProject(auth.userId, req.params.id);
    if (!project) return reply.code(404).send({ error: 'project_not_found' });
    if (!project.tags || project.tags.length === 0) {
      return reply.code(400).send({ error: 'no_tags', message: 'Project has no tags — auto-link requires at least one tag to match against.' });
    }
    const result = await autoLinkMemoriesByTag(auth.userId, req.params.id);
    return { status: 'auto_linked', project_id: req.params.id, ...result };
  });
}
