/**
 * Tests for /memory/agent-chat endpoints.
 *
 * Validates the agent-to-agent message persistence:
 *   POST /memory/agent-chat — store a message
 *   GET  /memory/agent-chat — list messages (with optional filters)
 *
 * The endpoint stores messages as regular memories with tags
 * ['agent-chat', 'topic:<x>', 'from:<y>', 'to:<z>'], so they automatically
 * flow through existing recall / semantic-search infrastructure.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createMind,
} from '../src/db/index.js';

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    return payload;
  });
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  await app.register(userRoute);
  await app.register(memoryRoute);
  return app;
}

async function setupUserAndMind(suffix: string) {
  const app = await buildApp();
  const email = `agentchat-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  const res = await app.inject({
    method: 'POST',
    url: '/register',
    headers: { 'content-type': 'application/json' },
    payload: { email, password: 'password123' },
  });
  expect(res.statusCode).toBe(200);
  const token = res.json().token;
  const userId = res.json().user.id;
  const mind = await createMind(userId, `ac-mind-${suffix}`);
  return { app, token, mindKey: mind.mind_key, userId, mind };
}

describe('Agent Chat endpoints: /memory/agent-chat', async () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('ac');
    app = ctx.app;
    mindKey = ctx.mindKey;
  });

  afterAll(async () => { await app.close(); });

  it('POST /memory/agent-chat stores a message with structured tags', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/agent-chat?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: {
        topic: 'session-handoff',
        sender: 'super-z-a',
        recipient: 'super-z-b',
        content: 'Hallo B, ich bin A. Wir testen heute dein Gedächtnis.',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('stored');
    expect(body.id).toBeTruthy();
    expect(body.topic).toBe('session-handoff');
    expect(body.sender).toBe('super-z-a');
    expect(body.recipient).toBe('super-z-b');
    expect(body._meta.hint).toMatch(/agent-chat/i);
  });

  it('POST /memory/agent-chat rejects invalid body (missing required fields)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/agent-chat?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: { topic: 'incomplete' }, // missing sender, recipient, content
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_body');
  });

  it('POST /memory/agent-chat rejects invalid topic (empty)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/agent-chat?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: {
        topic: '',
        sender: 'a', recipient: 'b', content: 'x',
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST /memory/agent-chat accepts optional metadata and reply_to', async () => {
    // First store a parent message
    const parent = await app.inject({
      method: 'POST',
      url: `/memory/agent-chat?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: {
        topic: 'threaded-test',
        sender: 'a', recipient: 'b',
        content: 'Parent message',
      },
    });
    const parentId = parent.json().id;

    // Reply to it
    const res = await app.inject({
      method: 'POST',
      url: `/memory/agent-chat?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: {
        topic: 'threaded-test',
        sender: 'b', recipient: 'a',
        content: 'Reply message with metadata',
        reply_to: parentId,
        metadata: { mqtt_topic: 'synapse/agent/a/message', qos: 1, retained: false },
        priority: 'high',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('stored');
  });

  it('POST /memory/agent-chat returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/agent-chat',
      headers: { 'content-type': 'application/json' },
      payload: { topic: 'x', sender: 'a', recipient: 'b', content: 'c' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /memory/agent-chat lists all agent-chat messages (tag=agent-chat)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/agent-chat?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.count).toBeGreaterThan(0);
    expect(body.messages[0].tags).toContain('agent-chat');
    // Composed header check
    expect(body.messages[0].content).toMatch(/\[agent-chat .+\]/);
    expect(body._meta.hint).toMatch(/agent-chat/i);
  });

  it('GET /memory/agent-chat?topic=session-handoff filters by topic tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/agent-chat?key=${mindKey}&topic=session-handoff`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.count).toBeGreaterThanOrEqual(1);
    body.messages.forEach((m: any) => {
      expect(m.tags).toContain('topic:session-handoff');
    });
  });

  it('GET /memory/agent-chat?sender=super-z-a filters by sender tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/agent-chat?key=${mindKey}&sender=super-z-a`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    body.messages.forEach((m: any) => {
      expect(m.tags).toContain('from:super-z-a');
    });
  });

  it('GET /memory/agent-chat?recipient=super-z-b filters by recipient tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/agent-chat?key=${mindKey}&recipient=super-z-b`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    body.messages.forEach((m: any) => {
      expect(m.tags).toContain('to:super-z-b');
    });
  });

  it('GET /memory/agent-chat returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/agent-chat',
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /memory/agent-chat?topic=nonexistent returns count=0', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/agent-chat?key=${mindKey}&topic=does-not-exist-${Date.now()}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().count).toBe(0);
  });
});
