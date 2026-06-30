import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createUser,
  createInstallCode, redeemInstallCode,
  listComputers, getComputer, deleteComputer, disableComputer,
  createCommand, listCommands, getCommand,
  postCommandResult, pollCommandsAsync,
  VALID_COMMAND_TYPES,
  pool,
} from '../src/db/index.js';

async function makeUser() {
  return await createUser(`comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, 'pw', 'Comp User');
}

// === Install codes ===
describe('Computer install codes', async () => {
  it('creates an install code with 24h lifetime', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    expect(code.code).toBeDefined();
    expect(code.code.length).toBe(12);
    expect(code.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000) + 23 * 3600);
  });

  it('invalidates previous unused codes when creating a new one', async () => {
    const user = await makeUser();
    const c1 = await createInstallCode(user.id);
    const c2 = await createInstallCode(user.id);
    expect(c1.code).not.toBe(c2.code);

    // c1 should now be expired
    const result = await redeemInstallCode(c1.code, {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(result).toBeNull();
  });

  it('redeems a valid code and creates a computer', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    const result = await redeemInstallCode(code.code, {
      name: 'my-laptop', platform: 'darwin', platform_release: '14.0', python: '3.12.0',
    });
    expect(result).not.toBeNull();
    expect(result!.computer_id).toBeDefined();
    expect(result!.computer_token).toBeDefined();
    expect(result!.name).toBe('my-laptop');
  });

  it('rejects invalid code', async () => {
    expect(await redeemInstallCode('INVALID-CODE-XX', {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });

  it('rejects expired code', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    // Manually expire it via raw SQL (PostgreSQL parameterized query).
    await pool.query(
      'UPDATE computer_install_codes SET expires_at = $1 WHERE code = $2',
      [Math.floor(Date.now() / 1000) - 1, code.code]
    );
    expect(await redeemInstallCode(code.code, {
      name: 'test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });

  it('rejects already-used code', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    await redeemInstallCode(code.code, {
      name: 'first', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    // Try to redeem again
    expect(await redeemInstallCode(code.code, {
      name: 'second', platform: 'linux', platform_release: '6.0', python: '3.12',
    })).toBeNull();
  });
});

// === Computers ===
describe('Computer management', async () => {
  it('lists computers for a user', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    await redeemInstallCode(code.code, {
      name: 'list-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    const list = await listComputers(user.id);
    expect(list.length).toBe(1);
    expect(list[0].name).toBe('list-test');
  });

  it('does not list computers belonging to other users', async () => {
    const u1 = await makeUser();
    const u2 = await makeUser();
    const code = await createInstallCode(u1.id);
    await redeemInstallCode(code.code, {
      name: 'private', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect((await listComputers(u2.id)).length).toBe(0);
  });

  it('deletes a computer', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'delete-me', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    expect(await deleteComputer(user.id, computer_id)).toBe(true);
    expect(await getComputer(user.id, computer_id)).toBeUndefined();
  });

  it('disables a computer (revoke without delete)', async () => {
    const user = await makeUser();
    const code = await createInstallCode(user.id);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'disable-me', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    expect(await disableComputer(user.id, computer_id)).toBe(true);
    const comp = await getComputer(user.id, computer_id);
    expect(comp.disabled).toBe(1);
  });
});

// === Commands ===
describe('Computer commands', async () => {
  let userId: string;
  let computerId: string;

  beforeAll(async () => {
    const user = await makeUser();
    userId = user.id;
    const code = await createInstallCode(user.id);
    const result = await redeemInstallCode(code.code, {
      name: 'cmd-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    computerId = result.computer_id;
  });

  it('creates a screenshot command', async () => {
    const cmd = await createCommand(userId, computerId, 'screenshot', {});
    expect(cmd.id).toBeDefined();
    expect(cmd.type).toBe('screenshot');
    expect(cmd.status).toBe('pending');
  });

  it('rejects invalid command type', async () => {
    await expect(createCommand(userId, computerId, 'hack-the-planet' as any, {})).rejects.toThrow();
  });

  it('rejects command for non-existent computer', async () => {
    await expect(createCommand(userId, 'nonexistent-comp', 'screenshot', {})).rejects.toThrow();
  });

  it('polls pending commands and marks them as running', async () => {
    // Use a fresh computer so we don't pick up commands from other tests
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'poll-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    await createCommand(userId, computer_id, 'screenshot', { region: 'fullscreen' });
    await createCommand(userId, computer_id, 'click', { x: 100, y: 200 });

    // pollCommandsAsync with minimal wait — one loop iteration to find pending commands
    const polled = await pollCommandsAsync(computer_id, 0.01);
    expect(polled.length).toBe(2);
    // After polling, the records in DB should be marked as 'running'
    const cmds = await listCommands(userId, computer_id);
    const ourCmds = cmds.filter(c => c.status === 'running');
    expect(ourCmds.length).toBe(2);
  });

  it('returns empty when no pending commands', async () => {
    // Fresh computer, no commands yet
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'empty-poll', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const polled = await pollCommandsAsync(computer_id, 0.01);
    expect(polled.length).toBe(0);
  });

  it('posts a command result', async () => {
    // Fresh computer, single command
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'result-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const cmd = await createCommand(userId, computer_id, 'screenshot', {});
    // Poll to mark as running first
    await pollCommandsAsync(computer_id, 0.01);
    const ok = await postCommandResult(computer_id, cmd.id, { ok: true, data: 'base64...' });
    expect(ok).toBe(true);

    const fetched = await getCommand(userId, cmd.id);
    expect(fetched.status).toBe('done');
    expect(fetched.result).toEqual({ ok: true, data: 'base64...' });
  });

  it('rejects result for non-running command', async () => {
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'reject-result', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    const cmd = await createCommand(userId, computer_id, 'screenshot', {});
    // Don't poll — command is still 'pending', not 'running'
    const ok = await postCommandResult(computer_id, cmd.id, { ok: true });
    expect(ok).toBe(false);
  });

  it('lists commands', async () => {
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'list-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    await createCommand(userId, computer_id, 'screenshot', {});
    await createCommand(userId, computer_id, 'click', { x: 50, y: 75 });
    const list = await listCommands(userId, computer_id);
    expect(list.length).toBeGreaterThanOrEqual(2);
  });

  it('does not list commands for another user', async () => {
    const code = await createInstallCode(userId);
    const { computer_id } = await redeemInstallCode(code.code, {
      name: 'isol-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    })!;
    await createCommand(userId, computer_id, 'screenshot', {});
    const other = await makeUser();
    expect((await listCommands(other.id, computer_id)).length).toBe(0);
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
describe('Computer registration rate limiting (M-10)', async () => {
  it('does not rate-limit in test mode (NODE_ENV=test)', async () => {
    // Rate limiting is disabled when NODE_ENV=test.
    // createInstallCode() invalidates all previous unused codes for the user
    // (only one valid code at a time). So we test that the latest code works
    // and can be redeemed, and an already-redeemed code returns null.
    const user = await makeUser();
    // Create a single code (not Promise.all — that would invalidate codes
    // concurrently and produce race conditions)
    const code = await createInstallCode(user.id);
    // Redeem it — should succeed
    const result = await redeemInstallCode(code.code, {
      name: 'rate-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(result).not.toBeNull();
    // Already-used code should return null (can't redeem twice)
    const reused = await redeemInstallCode(code.code, {
      name: 'should-fail', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(reused).toBeNull();
    // Create a new code after the first was used — should also work
    const code2 = await createInstallCode(user.id);
    const result2 = await redeemInstallCode(code2.code, {
      name: 'second-test', platform: 'linux', platform_release: '6.0', python: '3.12',
    });
    expect(result2).not.toBeNull();
  });
});
