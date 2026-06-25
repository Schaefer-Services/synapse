import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import db from '../src/db/index.js';
import {
  createUser,
  createInstallCode, redeemInstallCode,
  listComputers, getComputer, deleteComputer, disableComputer,
  createCommand, listCommands, getCommand,
  postCommandResult, pollCommandsAsync,
  VALID_COMMAND_TYPES,
} from '../src/db/index.js';

function makeUser() {
  return createUser(`comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, 'pw', 'Comp User');
}

// === Install codes ===
describe('Computer install codes', () => {
  it('creates an install code with 24h lifetime', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    expect(code.code).toBeDefined();
    expect(code.code.length).toBe(12);
    expect(code.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000) + 23 * 3600);
  });

  it('invalidates previous unused codes when creating a new one', () => {
    const user = makeUser();
    const c1 = createInstallCode(user.id);
    const c2 = createInstallCode(user.id);
    expect(c1.code).not.toBe(c2.code);

    // c1 should now be expired
    const result = redeemInstallCode(c1.code, {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(result).toBeNull();
  });

  it('redeems a valid code and creates a computer', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    const result = redeemInstallCode(code.code, {
      name: 'my-laptop', platform: 'darwin', platform_release: '14.0', python: '3.12.0',
    });
    expect(result).not.toBeNull();
    expect(result!.computer_id).toBeDefined();
    expect(result!.computer_token).toBeDefined();
    expect(result!.name).toBe('my-laptop');
  });

  it('rejects invalid code', () => {
    expect(redeemInstallCode('INVALID-CODE-XX', {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });

  it('rejects expired code', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    // Manually expire it via raw SQL
    db!.prepare('UPDATE computer_install_codes SET expires_at = ? WHERE code = ?')
      .run(Math.floor(Date.now() / 1000) - 1, code.code);
    expect(redeemInstallCode(code.code, {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });

  it('rejects already-used code', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    redeemInstallCode(code.code, {
      name: 'first', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    // Try to redeem again
    expect(redeemInstallCode(code.code, {
      name: 'second', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });
});

// === Computers ===
describe('Computer management', () => {
  it('lists computers for a user', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    redeemInstallCode(code.code, {
      name: 'list-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    const list = listComputers(user.id);
    expect(list.length).toBe(1);
    expect(list[0].name).toBe('list-test');
  });

  it('does not list computers belonging to other users', () => {
    const u1 = makeUser();
    const u2 = makeUser();
    const code = createInstallCode(u1.id);
    redeemInstallCode(code.code, {
      name: 'private', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(listComputers(u2.id).length).toBe(0);
  });

  it('deletes a computer', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'delete-me', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    expect(deleteComputer(user.id, computer_id)).toBe(true);
    expect(getComputer(user.id, computer_id)).toBeUndefined();
  });

  it('disables a computer (revoke without delete)', () => {
    const user = makeUser();
    const code = createInstallCode(user.id);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'disable-me', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    expect(disableComputer(user.id, computer_id)).toBe(true);
    const comp = getComputer(user.id, computer_id);
    expect(comp.disabled).toBe(1);
  });
});

// === Commands ===
describe('Computer commands', () => {
  let userId: string;
  let computerId: string;

  beforeAll(() => {
    const user = makeUser();
    userId = user.id;
    const code = createInstallCode(user.id);
    const result = redeemInstallCode(code.code, {
      name: 'cmd-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    computerId = result.computer_id;
  });

  it('creates a screenshot command', () => {
    const cmd = createCommand(userId, computerId, 'screenshot', {});
    expect(cmd.id).toBeDefined();
    expect(cmd.type).toBe('screenshot');
    expect(cmd.status).toBe('pending');
  });

  it('rejects invalid command type', () => {
    expect(() => createCommand(userId, computerId, 'hack-the-planet' as any, {})).toThrow();
  });

  it('rejects command for non-existent computer', () => {
    expect(() => createCommand(userId, 'nonexistent-comp', 'screenshot', {})).toThrow();
  });

  it('polls pending commands and marks them as running', async () => {
    // Use a fresh computer so we don't pick up commands from other tests
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'poll-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    createCommand(userId, computer_id, 'screenshot', { region: 'fullscreen' });
    createCommand(userId, computer_id, 'click', { x: 100, y: 200 });

    // pollCommandsAsync with minimal wait — one loop iteration to find pending commands
    const polled = await pollCommandsAsync(computer_id, 0.01);
    expect(polled.length).toBe(2);
    // After polling, the records in DB should be marked as 'running'
    const cmds = listCommands(userId, computer_id);
    const ourCmds = cmds.filter(c => c.status === 'running');
    expect(ourCmds.length).toBe(2);
  });

  it('returns empty when no pending commands', async () => {
    // Fresh computer, no commands yet
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'empty-poll', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const polled = await pollCommandsAsync(computer_id, 0.01);
    expect(polled.length).toBe(0);
  });

  it('posts a command result', async () => {
    // Fresh computer, single command
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'result-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const cmd = createCommand(userId, computer_id, 'screenshot', {});
    // Poll to mark as running first
    await pollCommandsAsync(computer_id, 0.01);
    const ok = postCommandResult(computer_id, cmd.id, { ok: true, data: 'base64...' });
    expect(ok).toBe(true);

    const fetched = getCommand(userId, cmd.id);
    expect(fetched.status).toBe('done');
    expect(fetched.result).toEqual({ ok: true, data: 'base64...' });
  });

  it('rejects result for non-running command', () => {
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'reject-result', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const cmd = createCommand(userId, computer_id, 'screenshot', {});
    // Don't poll — command is still 'pending', not 'running'
    const ok = postCommandResult(computer_id, cmd.id, { ok: true });
    expect(ok).toBe(false);
  });

  it('lists commands', () => {
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'list-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    createCommand(userId, computer_id, 'screenshot', {});
    createCommand(userId, computer_id, 'click', { x: 50, y: 75 });
    const list = listCommands(userId, computer_id);
    expect(list.length).toBeGreaterThanOrEqual(2);
  });

  it('does not list commands for another user', () => {
    const code = createInstallCode(userId);
    const { computer_id } = redeemInstallCode(code.code, {
      name: 'isol-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    createCommand(userId, computer_id, 'screenshot', {});
    const other = makeUser();
    expect(listCommands(other.id, computer_id).length).toBe(0);
  });
});

describe('VALID_COMMAND_TYPES', () => {
  it('includes the standard command types', () => {
    expect(VALID_COMMAND_TYPES.has('screenshot')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('click')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('type')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('key')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('scroll')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('drag')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('move')).toBe(true);
  });

  it('includes CDP-specific command types', () => {
    expect(VALID_COMMAND_TYPES.has('cdp_eval')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('cdp_click')).toBe(true);
    expect(VALID_COMMAND_TYPES.has('cdp_type')).toBe(true);
  });
});

// === Computer registration rate limiting (M-10) ===
describe('Computer registration rate limiting (M-10)', () => {
  it('does not rate-limit in test mode (NODE_ENV=test)', async () => {
    // Rate limiting is disabled when NODE_ENV=test.
    // Verify that multiple install codes can be created and redeemed in tests.
    const user = makeUser();
    const codes = Array.from({ length: 3 }, () => createInstallCode(user.id));
    // Each code should work (only the latest one, as older ones are invalidated)
    const result = redeemInstallCode(codes[2].code, {
      name: 'rate-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(result).not.toBeNull();
    // Previous codes should be invalidated
    const old = redeemInstallCode(codes[0].code, {
      name: 'should-fail', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(old).toBeNull();
  });
});
