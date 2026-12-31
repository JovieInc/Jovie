// @vitest-environment node
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import WebSocket from 'ws';
import { launch } from './dev-emulate.mjs';
import { startDatabase } from './dev-emulate-db.mjs';

const { docker, spawn, sql, migrate } = vi.hoisted(() => ({
  docker: vi.fn(),
  spawn: vi.fn(),
  sql: Object.assign(vi.fn(), { end: vi.fn() }),
  migrate: vi.fn(),
}));
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal()),
  execFile: Object.assign(vi.fn(), {
    [Symbol.for('nodejs.util.promisify.custom')]: docker,
  }),
  spawn,
}));
vi.mock('postgres', () => ({ default: () => sql }));
vi.mock('drizzle-orm/postgres-js', () => ({ drizzle: client => client }));
vi.mock('drizzle-orm/postgres-js/migrator', () => ({ migrate }));
vi.mock('@neondatabase/serverless', () => ({ neonConfig: {} }));

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['VERCEL', 'VERCEL_ENV', 'VERCEL_TARGET_ENV', 'APP_ENV'])
    vi.stubEnv(key, undefined);
  docker.mockResolvedValue({ stdout: '127.0.0.1:32323' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

test('migrates and seeds before launching Next with isolated credentials and cleans up on failure', async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://remote.invalid');
  const kit = {
    env: {
      STRIPE_SECRET_KEY: 'local',
      STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: 'price_local',
      STRIPE_WEBHOOK_SECRET: 'local',
      RESEND_API_KEY: 'local',
      AI_GATEWAY_API_KEY: 'local',
      JOVIE_EMULATE: '1',
    },
    url: () => 'http://127.0.0.1:4000',
    close: vi.fn(),
  };
  const start = vi.fn(async () => kit);
  spawn.mockImplementationOnce(() => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('exit', 1));
    return child;
  });
  await expect(launch(start)).rejects.toThrow('Next dev exited unexpectedly');
  expect(migrate).toHaveBeenCalledWith(sql, {
    migrationsFolder: 'drizzle/migrations',
  });
  expect(sql.mock.calls[0][0][0]).toContain('Demo Artist');
  expect(sql.end).toHaveBeenCalledBefore(spawn);
  const { env } = spawn.mock.calls[0][2];
  expect(env.DATABASE_URL).toMatch(
    /^postgresql:\/\/postgres:\w+@127\.0\.0\.1:32323\/jovie_dev$/
  );
  expect(env.BETTER_AUTH_URL).toBe(start.mock.calls[0][0].appUrl);
  expect(env.HELICONE_GATEWAY_BASE_URL).toBe('http://127.0.0.1:4000/v4/ai');
  expect(kit.close).toHaveBeenCalledOnce();
  expect(docker).toHaveBeenLastCalledWith('docker', [
    'rm',
    '-f',
    docker.mock.calls[0][1][4],
  ]);
});

test('rejects a publicly bound database before migration', async () => {
  docker
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ stdout: '0.0.0.0:5432' });
  await expect(startDatabase()).rejects.toThrow('loopback Postgres port');
  expect(migrate).not.toHaveBeenCalled();
  expect(docker).toHaveBeenLastCalledWith('docker', [
    'rm',
    '-f',
    expect.any(String),
  ]);
});

test('the bridge forwards bytes to the reserved loopback upstream', async () => {
  const echo = createServer(socket => socket.pipe(socket));
  echo.listen(0, '127.0.0.1');
  await once(echo, 'listening');
  let db;
  try {
    docker.mockResolvedValue({ stdout: '127.0.0.1:' + echo.address().port });
    db = await startDatabase();
    const socket = new WebSocket('ws://127.0.0.1:' + db.bridgePort + '/v2');
    await once(socket, 'open');
    socket.send(Buffer.from([0, 1, 255]));
    const [data] = await once(socket, 'message');
    expect(data).toEqual(Buffer.from([0, 1, 255]));
    socket.close();
    await once(socket, 'close');
  } finally {
    await db?.close();
    echo.close();
  }
});

test('Next adapter confines Neon to development and loopback', async ({
  onTestFinished,
}) => {
  const { neonConfig: commonJS } = createRequire(import.meta.url)(
    '@neondatabase/serverless'
  );
  const { wsProxy, useSecureWebSocket, pipelineConnect } = commonJS;
  onTestFinished(() => {
    Object.assign(commonJS, { wsProxy, useSecureWebSocket, pipelineConnect });
  });
  vi.stubEnv('DATABASE_URL', 'postgresql://127.0.0.1:32323/jovie_dev');
  vi.stubEnv('JOVIE_DEV_BRIDGE_PORT', '41234');
  const { default: adapter } = await import('./dev-emulate-neon.mjs');
  const { neonConfig } = await import('@neondatabase/serverless');
  expect(commonJS.wsProxy('127.0.0.1')).toBe('127.0.0.1:41234/v2');
  expect(neonConfig.wsProxy('127.0.0.1')).toBe('127.0.0.1:41234/v2');
  expect(() => neonConfig.wsProxy('example.com')).toThrow('loopback');
  expect(() => adapter.modifyConfig({}, { phase: 'build' })).toThrow(
    'Development only'
  );
  expect(
    adapter.modifyConfig(
      { serverExternalPackages: [] },
      { phase: 'phase-development-server' }
    ).serverExternalPackages
  ).toContain('@neondatabase/serverless');
});
