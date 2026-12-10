import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FetchImplementation } from './client.js';
import { server } from './fixtures/mesh-hub-stub.js';
import { meshCredentials, runMesh } from './mesh.js';
import {
  flushOutbox,
  MESH_HUB_DEFAULT_URL as HUB,
  hubSend,
  outboxDir,
} from './mesh-hub.js';

const TOKEN = `t_${'y'.repeat(60)}`;
const SENDER_ID = '44444444-4444-4444-8444-444444444444';
let state: string;
let env: Record<string, string>;

beforeEach(async () => {
  state = await mkdtemp(join(tmpdir(), 'mesh-chaos-'));
  env = {
    JOVIE_MESH_TOKEN: TOKEN,
    JOVIE_MESH_SENDER_ID: SENDER_ID,
    JOVIE_MESH_SENDER_KIND: 'claude',
    JOVIE_MESH_STATE_DIR: state,
  };
});
afterEach(() => rm(state, { recursive: true, force: true }));

describe('mesh local state and credential failures', () => {
  it('honors --as over env and rejects malformed credentials without falling back', async () => {
    const keychain = {
      read: async () => ({ account: SENDER_ID, secret: TOKEN }),
      create: async () => {},
    };
    const flags = { as: 'codex' };
    await expect(
      meshCredentials(flags, { env, keychain })
    ).resolves.toMatchObject({
      senderKind: 'codex',
      token: TOKEN,
    });
    await expect(
      meshCredentials(flags, {
        env: { ...env, JOVIE_MESH_TOKEN: `${TOKEN}\ninvalid` },
        keychain,
      })
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'JOVIE_MESH_TOKEN is not a valid mesh credential.',
    });
  });

  it.each(['{"body":', '{"body":null}', 'null'])(
    'preserves corrupt outbox state (%s) without sending it',
    async text => {
      const api = server(() => ({ status: 202, body: { ok: true } }));
      const deps = { env, fetchImpl: api.fetchImpl };
      const dir = outboxDir('claude', deps);
      await mkdir(dir, { recursive: true });
      const file = join(dir, 'corrupt.json');
      await writeFile(file, text);
      await expect(flushOutbox('claude', TOKEN, deps)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        message: expect.stringContaining('corrupt.json'),
      });
      expect(api.calls).toEqual([]);
      expect(await readFile(file, 'utf8')).toBe(text);
    }
  );

  it('distinguishes an unreadable outbox from an empty one', async () => {
    const api = server(() => ({ status: 202, body: { ok: true } }));
    const deps = { env, fetchImpl: api.fetchImpl };
    const dir = outboxDir('claude', deps);
    await expect(flushOutbox('claude', TOKEN, deps)).resolves.toMatchObject({
      sent: 0,
    });
    if (process.platform === 'win32' || process.getuid?.() === 0) {
      await mkdir(dirname(dir), { recursive: true });
      await writeFile(dir, 'not a directory');
    } else {
      await mkdir(dir, { recursive: true });
      await chmod(dir, 0o000);
    }
    try {
      await expect(flushOutbox('claude', TOKEN, deps)).rejects.toThrow(
        'Cannot read the mesh outbox'
      );
      expect(api.calls).toEqual([]);
    } finally {
      if (process.platform !== 'win32' && process.getuid?.() !== 0)
        await chmod(dir, 0o700);
    }
  });

  it('keeps an auth-rejected message for replay after credential renewal', async () => {
    const denied = server(() => ({
      status: 401,
      body: { ok: false, code: 'unauthorized' },
    }));
    const deps = { env, fetchImpl: denied.fetchImpl };
    await expect(
      hubSend('keep this', { to: 'codex' }, deps)
    ).rejects.toMatchObject({
      status: 401,
      apiCode: 'unauthorized',
    });
    const accepted = server(() => ({ status: 202, body: { ok: true } }));
    await expect(
      flushOutbox('claude', TOKEN, { ...deps, fetchImpl: accepted.fetchImpl })
    ).resolves.toEqual({
      sent: 1,
      dropped: [],
      pending: 0,
    });
    expect(accepted.calls[0]?.body).toMatchObject({ body: 'keep this' });
  });

  it('aborts the legacy watcher when hub credentials are rejected', async () => {
    let startLegacy = () => {};
    const legacyStarted = new Promise<void>(resolve => {
      startLegacy = resolve;
    });
    let legacyStopped = false;
    const fetchImpl: FetchImplementation = async (input, init) => {
      if (String(input).startsWith(HUB)) {
        await legacyStarted;
        return new Response('{"code":"unauthorized"}', { status: 401 });
      }
      startLegacy();
      await new Promise<void>(resolve => {
        init?.signal?.addEventListener(
          'abort',
          () => {
            legacyStopped = true;
            resolve();
          },
          { once: true }
        );
      });
      throw new Error('Legacy request canceled by the signal');
    };
    await expect(
      runMesh(['mesh', 'watch'], {}, { env, fetchImpl })
    ).rejects.toMatchObject({ status: 401 });
    expect(legacyStopped).toBe(true);
  });
});
