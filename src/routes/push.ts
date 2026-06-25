import type { FastifyInstance } from 'fastify';
// @ts-ignore - web-push has no types
import webpush from 'web-push';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireUser } from '../lib/auth.js';

// VAPID keys - generate if not in env, then cache
let vapidKeys: { publicKey: string; privateKey: string } | null = null;

function getVapidKeys(): { publicKey: string; privateKey: string } {
  if (vapidKeys) return vapidKeys;

  const envPublic = process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;

  if (envPublic && envPrivate) {
    vapidKeys = { publicKey: envPublic, privateKey: envPrivate };
  } else {
    // Generate once at startup (will change on restart unless saved to env)
    const generated = webpush.generateVAPIDKeys();
    vapidKeys = generated;
    console.log('VAPID keys auto-generated. Add to .env for persistence:');
    console.log('VAPID_PUBLIC_KEY=' + generated.publicKey);
    console.log('VAPID_PRIVATE_KEY=<set via environment variable>');
    console.warn('[SECURITY] VAPID private key was auto-generated and is NOT logged. Set VAPID_PRIVATE_KEY env var for persistence.');
  }

  const keys = vapidKeys!;
  webpush.setVapidDetails(
    'mailto:noreply@schaefer.zone',
    keys.publicKey,
    keys.privateKey
  );

  return keys;
}

const SubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string(),
    auth: z.string(),
  }),
});

export function sendPushNotification(userId: string, title: string, body: string) {
  try {
    const keys = getVapidKeys();
    const subs = db.prepare(
      'SELECT * FROM push_subscriptions WHERE user_id = ?'
    ).all(userId) as any[];

    const payload = JSON.stringify({ title, body, url: '/chat' });

    for (const sub of subs) {
      webpush.sendNotification({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.keys_p256dh, auth: sub.keys_auth },
      }, payload).catch((err: any) => {
        // If subscription is invalid (410 Gone), remove it
        if (err.statusCode === 410 || err.statusCode === 404) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
          console.log('Removed expired push subscription ' + sub.id);
        } else {
          console.error('Push error:', err.message);
        }
      });
    }
  } catch (err: any) {
    console.error('sendPushNotification error:', err);
  }
}

export default async function (app: FastifyInstance) {
  // GET /push/vapid-public-key - return public key for client
  app.get('/push/vapid-public-key', async (req, reply) => {
    const keys = getVapidKeys();
    return { publicKey: keys.publicKey };
  });

  // POST /push/subscribe - save push subscription (JWT auth)
  app.post('/push/subscribe', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const parsed = SubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }

    const now = Math.floor(Date.now() / 1000);
    // Check if subscription already exists (by endpoint)
    const existing = db.prepare(
      'SELECT id FROM push_subscriptions WHERE user_id = ? AND endpoint = ?'
    ).get(userId, parsed.data.endpoint);

    if (existing) {
      return { status: 'already_subscribed', id: (existing as any).id };
    }

    const result = db.prepare(
      'INSERT INTO push_subscriptions (user_id, endpoint, keys_p256dh, keys_auth, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(userId, parsed.data.endpoint, parsed.data.keys.p256dh, parsed.data.keys.auth, now);

    return { status: 'subscribed', id: result.lastInsertRowid };
  });

  // POST /push/unsubscribe - remove push subscription (JWT auth)
  app.post('/push/unsubscribe', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const { endpoint } = req.body as any;
    if (endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
        .run(userId, endpoint);
    } else {
      // Remove all subscriptions for this user
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(userId);
    }

    return { status: 'unsubscribed' };
  });

  // POST /push/test - send test notification (JWT auth)
  app.post('/push/test', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    sendPushNotification(userId, '🧠 Synapse Chat', 'Push notifications are working!');
    return { status: 'sent' };
  });
}
