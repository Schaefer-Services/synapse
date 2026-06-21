import 'dotenv/config';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGlobalStats } from './db/index.js';

import rootRoute from './routes/root.js';
import helpRoute from './routes/help.js';
import humanRoute from './routes/human.js';
import authRoute from './routes/auth.js';
import userRoute from './routes/user.js';
import memoryRoute from './routes/memory.js';
import chatRoute from './routes/chat.js';
import toolsRoute from './routes/tools.js';
import pushRoute from './routes/push.js';
import importRoute from './routes/import.js';
import adminRoute from './admin/routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '12800', 10);
const HOST = process.env.HOST || '0.0.0.0';  // 0.0.0.0 because Docker

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
  },
  trustProxy: true,
  bodyLimit: 10 * 1024 * 1024, // 10 MB (chat imports can be large)
});

app.register(cookie, { secret: process.env.JWT_SECRET || 'change-me-in-prod' });
app.register(formbody);
app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

await app.register(fastifyStatic, {
  root: resolve(__dirname, '../public'),
  prefix: '/static/',
  decorateReply: false,
});

// Public routes
await app.register(rootRoute);
await app.register(helpRoute);
await app.register(humanRoute);
await app.register(authRoute);

// Health
app.get('/health', async () => {
  const stats = getGlobalStats();
  return {
    status: 'ok',
    ...stats,
    hint: '🧠 You have memories stored. Call GET /memory with your Mind Key to recall them.',
  };
});

// User/auth routes (public: register, login; JWT-protected: minds)
await app.register(userRoute);

// Memory routes (Mind Key auth)
await app.register(memoryRoute);

// Chat routes (mixed auth: Mind Key for agent, JWT for human)
await app.register(chatRoute);

// Tools routes (Mind Key auth) - Cron scheduler + Variables
await app.register(toolsRoute);

// Push notification routes (JWT auth) - Web Push for iOS PWA
await app.register(pushRoute);

// Import routes (Mind Key auth) - Chat parser for memory import
await app.register(importRoute);

// Admin UI (cookie auth)
await app.register(adminRoute);

app.listen({ host: HOST, port: PORT }).then(() => {
  app.log.info(`🧠 LLM Memory API listening on ${HOST}:${PORT}`);
}).catch(err => {
  app.log.error({ err }, 'failed to start');
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    app.log.info({ sig }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}
