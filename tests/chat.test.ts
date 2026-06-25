import { describe, it, expect } from 'vitest';
import {
  createUser, createMind,
  sendChatMessage, pollChatMessages, getChatHistory,
  getUnreadCount, searchChatMessages,
  changePassword, createPasswordReset, verifyPasswordReset, usePasswordReset,
  getUserById, listAllUsers,
  verifyUser,
} from '../src/db/index.js';

// === Chat ===
describe('Chat messages', () => {
  it('sends a message and retrieves it via history', () => {
    const user = createUser('chat1@example.com', 'pw', 'Chat1 User');
    const msg = sendChatMessage(user.id, 'Hello from human', 'human');
    expect(msg.id).toBeDefined();
    expect(msg.role).toBe('human');
    expect(msg.content).toBe('Hello from human');

    const history = getChatHistory(user.id);
    expect(history.length).toBe(1);
    expect(history[0].content).toBe('Hello from human');
  });

  it('polls for unread messages and marks them as read', () => {
    const user = createUser('chat2@example.com', 'pw', 'Chat2 User');
    // Agent polls for messages sent by human (role='human')
    sendChatMessage(user.id, 'msg from human 1', 'human');
    sendChatMessage(user.id, 'msg from human 2', 'human');

    expect(getUnreadCount(user.id, 'human')).toBe(2);

    const polled = pollChatMessages(user.id, 'human');
    expect(polled.length).toBe(2);

    // After polling, all are marked as read
    expect(getUnreadCount(user.id, 'human')).toBe(0);
  });

  it('only returns unread messages on poll', () => {
    const user = createUser('chat3@example.com', 'pw', 'Chat3 User');
    sendChatMessage(user.id, 'first', 'human');
    sendChatMessage(user.id, 'second', 'human');

    // First poll: gets both
    const first = pollChatMessages(user.id, 'human');
    expect(first.length).toBe(2);

    // Send a third
    sendChatMessage(user.id, 'third', 'human');

    // Second poll: gets only the third (others marked as read)
    const second = pollChatMessages(user.id, 'human');
    expect(second.length).toBe(1);
    expect(second[0].content).toBe('third');
  });

  it('supports reply_to_id quoting', () => {
    const user = createUser('reply@example.com', 'pw', 'Reply User');
    const m1 = sendChatMessage(user.id, 'original', 'human');
    const m2 = sendChatMessage(user.id, 'reply', 'agent', m1.id as number);

    const history = getChatHistory(user.id);
    expect(history.length).toBe(2);
    const reply = history.find(m => m.content === 'reply');
    expect(reply).toBeDefined();
    expect(reply!.reply_to_id).toBe(m1.id);
    // The history JOIN should also populate quoted_content
    expect((reply as any).quoted_content).toBe('original');
  });

  it('searches chat messages', () => {
    const user = createUser('searchc@example.com', 'pw', 'SearchC User');
    sendChatMessage(user.id, 'deploy the kubernetes cluster', 'human');
    sendChatMessage(user.id, 'check the database backup', 'human');
    sendChatMessage(user.id, 'restart kubernetes pods', 'agent');

    const results = searchChatMessages(user.id, 'kubernetes');
    expect(results.length).toBe(2);
  });

  it('does not leak messages across users', () => {
    const u1 = createUser('isol1@example.com', 'pw', 'Iso1');
    const u2 = createUser('isol2@example.com', 'pw', 'Iso2');
    sendChatMessage(u1.id, 'private to u1', 'human');
    expect(getChatHistory(u2.id).length).toBe(0);
  });
});

// === Password management ===
describe('Password change', () => {
  it('changes password with correct old password', () => {
    const user = createUser('pwc@example.com', 'pw', 'PWC User');
    const ok = changePassword(user.id, 'pw', 'new-pw');
    expect(ok).toBe(true);
    // New password works, old fails
    expect(verifyUser('pwc@example.com', 'new-pw')).not.toBeNull();
    expect(verifyUser('pwc@example.com', 'pw')).toBeNull();
  });

  it('rejects change with wrong old password', () => {
    const user = createUser('pwr@example.com', 'pw', 'PWR User');
    expect(changePassword(user.id, 'wrong', 'new')).toBe(false);
  });
});

describe('Password reset', () => {
  it('creates and verifies a reset token', () => {
    const user = createUser('reset@example.com', 'pw', 'Reset User');
    const token = createPasswordReset('reset@example.com');
    expect(token).not.toBeNull();

    const verified = verifyPasswordReset(token!);
    expect(verified).not.toBeNull();
    expect(verified!.userId).toBe(user.id);
    expect(verified!.email).toBe('reset@example.com');
  });

  it('returns null for unknown email', () => {
    expect(createPasswordReset('nobody@example.com')).toBeNull();
  });

  it('uses a reset token to set a new password', () => {
    createUser('use@example.com', 'old-pw', 'Use User');
    const token = createPasswordReset('use@example.com')!;
    const ok = usePasswordReset(token, 'new-pw');
    expect(ok).toBe(true);
    // Can now verify with new password
    expect(verifyUser('use@example.com', 'new-pw')).not.toBeNull();
    expect(verifyUser('use@example.com', 'old-pw')).toBeNull();
  });

  it('rejects reusing an already-used token', () => {
    createUser('reuse@example.com', 'old-pw', 'Reuse User');
    const token = createPasswordReset('reuse@example.com')!;
    usePasswordReset(token, 'new-pw');
    expect(usePasswordReset(token, 'another-pw')).toBe(false);
  });
});

// === User queries ===
describe('User queries', () => {
  it('gets user by id', () => {
    const user = createUser('getid@example.com', 'pw', 'GetID User');
    const fetched = getUserById(user.id);
    expect(fetched).toBeDefined();
    expect(fetched.email).toBe('getid@example.com');
    expect(fetched.display_name).toBe('GetID User');
    // password_hash should NOT be exposed
    expect(fetched.password_hash).toBeUndefined();
  });

  it('returns undefined for unknown user id', () => {
    expect(getUserById('nonexistent-uuid')).toBeUndefined();
  });

  it('lists all users with mind/memory counts', () => {
    const user = createUser('listu@example.com', 'pw', 'ListU User');
    createMind(user.id, 'mind1');
    createMind(user.id, 'mind2');

    const users = listAllUsers();
    const found = users.find(u => u.id === user.id);
    expect(found).toBeDefined();
    expect(found!.mind_count).toBe(2);
  });
});
