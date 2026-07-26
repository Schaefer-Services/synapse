import { describe, it, expect } from 'vitest';
import {
  createUser, createMind,
  sendChatMessage, pollChatMessages, getChatHistory,
  getUnreadCount, searchChatMessages, peekUnreadMessages,
  changePassword, createPasswordReset, verifyPasswordReset, usePasswordReset,
  getUserById, listAllUsers,
  verifyUser,
} from '../src/db/index.js';

// === Chat ===
describe('Chat messages', async () => {
  it('sends a message and retrieves it via history', async () => {
    const user = await createUser('chat1@example.com', 'pw', 'Chat1 User');
    const msg = await sendChatMessage(user.id, 'Hello from human', 'human');
    expect(msg.id).toBeDefined();
    expect(msg.role).toBe('human');
    expect(msg.content).toBe('Hello from human');

    const history = await getChatHistory(user.id);
    expect(history.length).toBe(1);
    expect(history[0].content).toBe('Hello from human');
  });

  it('polls for unread messages and marks them as read', async () => {
    const user = await createUser('chat2@example.com', 'pw', 'Chat2 User');
    // Agent polls for messages sent by human (role='human')
    await sendChatMessage(user.id, 'msg from human 1', 'human');
    await sendChatMessage(user.id, 'msg from human 2', 'human');

    expect(await getUnreadCount(user.id, 'human')).toBe(2);

    const polled = await pollChatMessages(user.id, 'human');
    expect(polled.length).toBe(2);

    // After polling, all are marked as read
    expect(await getUnreadCount(user.id, 'human')).toBe(0);
  });

  it('only returns unread messages on poll', async () => {
    const user = await createUser('chat3@example.com', 'pw', 'Chat3 User');
    await sendChatMessage(user.id, 'first', 'human');
    await sendChatMessage(user.id, 'second', 'human');

    // First poll: gets both
    const first = await pollChatMessages(user.id, 'human');
    expect(first.length).toBe(2);

    // Send a third
    await sendChatMessage(user.id, 'third', 'human');

    // Second poll: gets only the third (others marked as read)
    // Pass sinceId from the first poll to avoid the RECENT_READ_WINDOW reconnect fallback
    const second = await pollChatMessages(user.id, 'human', first[first.length-1].id);
    expect(second.length).toBe(1);
    expect(second[0].content).toBe('third');
  });

  it('supports reply_to_id quoting', async () => {
    const user = await createUser('reply@example.com', 'pw', 'Reply User');
    const m1 = await sendChatMessage(user.id, 'original', 'human');
    const m2 = await sendChatMessage(user.id, 'reply', 'agent', m1.id as number);

    const history = await getChatHistory(user.id);
    expect(history.length).toBe(2);
    const reply = history.find(m => m.content === 'reply');
    expect(reply).toBeDefined();
    expect(reply!.reply_to_id).toBe(m1.id);
    // The history JOIN should also populate quoted_content
    expect((reply as any).quoted_content).toBe('original');
  });

  it('searches chat messages', async () => {
    const user = await createUser('searchc@example.com', 'pw', 'SearchC User');
    await sendChatMessage(user.id, 'deploy the kubernetes cluster', 'human');
    await sendChatMessage(user.id, 'check the database backup', 'human');
    await sendChatMessage(user.id, 'restart kubernetes pods', 'agent');

    const results = await searchChatMessages(user.id, 'kubernetes');
    expect(results.length).toBe(2);
  });

  it('does not leak messages across users', async () => {
    const u1 = await createUser('isol1@example.com', 'pw', 'Iso1');
    const u2 = await createUser('isol2@example.com', 'pw', 'Iso2');
    await sendChatMessage(u1.id, 'private to u1', 'human');
    expect((await getChatHistory(u2.id)).length).toBe(0);
  });
});

// === Password management ===
describe('Password change', async () => {
  it('changes password with correct old password', async () => {
    const user = await createUser('pwc@example.com', 'pw', 'PWC User');
    const ok = await changePassword(user.id, 'pw', 'new-pw');
    expect(ok).toBe(true);
    // New password works, old fails
    expect(await verifyUser('pwc@example.com', 'new-pw')).not.toBeNull();
    expect(await verifyUser('pwc@example.com', 'pw')).toBeNull();
  });

  it('rejects change with wrong old password', async () => {
    const user = await createUser('pwr@example.com', 'pw', 'PWR User');
    expect(await changePassword(user.id, 'wrong', 'new')).toBe(false);
  });
});

describe('Password reset', async () => {
  it('creates and verifies a reset token', async () => {
    const user = await createUser('reset@example.com', 'pw', 'Reset User');
    const token = await createPasswordReset('reset@example.com');
    expect(token).not.toBeNull();

    const verified = await verifyPasswordReset(token!);
    expect(verified).not.toBeNull();
    expect(verified!.userId).toBe(user.id);
    expect(verified!.email).toBe('reset@example.com');
  });

  it('returns null for unknown email', async () => {
    expect(await createPasswordReset('nobody@example.com')).toBeNull();
  });

  it('uses a reset token to set a new password', async () => {
    await createUser('use@example.com', 'old-pw', 'Use User');
    const token = await createPasswordReset('use@example.com')!;
    const ok = await usePasswordReset(token, 'new-pw');
    expect(ok).toBe(true);
    // Can now verify with new password
    expect(await verifyUser('use@example.com', 'new-pw')).not.toBeNull();
    expect(await verifyUser('use@example.com', 'old-pw')).toBeNull();
  });

  it('rejects reusing an already-used token', async () => {
    await createUser('reuse@example.com', 'old-pw', 'Reuse User');
    const token = await createPasswordReset('reuse@example.com')!;
    await usePasswordReset(token, 'new-pw');
    expect(await usePasswordReset(token, 'another-pw')).toBe(false);
  });
});

// === User queries ===
describe('User queries', async () => {
  it('gets user by id', async () => {
    const user = await createUser('getid@example.com', 'pw', 'GetID User');
    const fetched = await getUserById(user.id);
    expect(fetched).toBeDefined();
    expect(fetched.email).toBe('getid@example.com');
    expect(fetched.display_name).toBe('GetID User');
    // password_hash should NOT be exposed
    expect(fetched.password_hash).toBeUndefined();
  });

  it('returns undefined for unknown user id', async () => {
    expect(await getUserById('nonexistent-uuid')).toBeUndefined();
  });

  it('lists all users with mind/memory counts', async () => {
    const user = await createUser('listu@example.com', 'pw', 'ListU User');
    await createMind(user.id, 'mind1');
    await createMind(user.id, 'mind2');

    const users = await listAllUsers();
    const found = users.find(u => u.id === user.id);
    expect(found).toBeDefined();
    expect(found!.mind_count).toBe(2);
  });

  it('peekUnreadMessages fetches unread WITHOUT marking as read', async () => {
    const user = await createUser('peek1@example.com', 'pw', 'Peek1 User');
    await sendChatMessage(user.id, 'peek msg 1', 'human');
    await sendChatMessage(user.id, 'peek msg 2', 'human');

    expect(await getUnreadCount(user.id, 'human')).toBe(2);

    // Peek should return both messages
    const peeked = await peekUnreadMessages(user.id, 'human');
    expect(peeked.length).toBe(2);
    expect(peeked[0].content).toBe('peek msg 1');
    expect(peeked[1].content).toBe('peek msg 2');

    // CRITICAL: peek must NOT mark as read — unread count stays 2
    expect(await getUnreadCount(user.id, 'human')).toBe(2);

    // A second peek should still return the same messages
    const peeked2 = await peekUnreadMessages(user.id, 'human');
    expect(peeked2.length).toBe(2);

    // pollChatMessages should still return them (because peek didn't consume)
    const polled = await pollChatMessages(user.id, 'human');
    expect(polled.length).toBe(2);

    // NOW they are marked as read
    expect(await getUnreadCount(user.id, 'human')).toBe(0);

    // A peek after poll returns nothing
    const peeked3 = await peekUnreadMessages(user.id, 'human');
    expect(peeked3.length).toBe(0);
  });

  it('peekUnreadMessages respects sinceId', async () => {
    const user = await createUser('peek2@example.com', 'pw', 'Peek2 User');
    const m1 = await sendChatMessage(user.id, 'old', 'human');
    await sendChatMessage(user.id, 'new', 'human');

    // Peek with sinceId = m1.id should return only the new one
    const peeked = await peekUnreadMessages(user.id, 'human', m1.id as number);
    expect(peeked.length).toBe(1);
    expect(peeked[0].content).toBe('new');

    // Still unread (peek doesn't consume)
    expect(await getUnreadCount(user.id, 'human')).toBe(2);
  });
});
