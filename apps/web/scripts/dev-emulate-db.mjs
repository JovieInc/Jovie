import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { WebSocketServer } from 'ws';

const run = promisify(execFile);
const host = '127.0.0.1';

// Same Neon wire protocol as the certification fixture, but a fixed upstream.
// Never let an HTTP client select a TCP destination or connect from a web page.
async function bridgeFor(port) {
  const bridge = new WebSocketServer({
    host,
    port: 0,
    path: '/v2',
    verifyClient: ({ req }) => !req.headers.origin,
  });
  bridge.on('connection', ws => {
    const tcp = connect({ host, port });
    ws.on('message', data => {
      if (Array.isArray(data)) tcp.write(Buffer.concat(data));
      else tcp.write(Buffer.isBuffer(data) ? data : new Uint8Array(data));
    });
    tcp.on('data', data => ws.send(data));
    tcp.on('error', () => ws.terminate());
    tcp.on('close', () => ws.close());
    ws.on('error', () => tcp.destroy());
    ws.on('close', () => tcp.destroy());
  });
  await once(bridge, 'listening');
  return bridge;
}

export async function startDatabase() {
  const name = 'jovie-dev-' + randomUUID();
  const password = randomBytes(32).toString('hex');
  let bridge;
  async function close() {
    if (bridge) {
      for (const socket of bridge.clients) socket.terminate();
      bridge.close();
    }
    await run('docker', ['rm', '-f', name]);
  }

  await run(
    'docker',
    [
      'run',
      '--rm',
      '-d',
      '--name',
      name,
      '-p',
      host + '::5432',
      '-e',
      'POSTGRES_PASSWORD',
      '-e',
      'POSTGRES_DB=jovie_dev',
      'postgres:17',
    ],
    { env: { ...process.env, POSTGRES_PASSWORD: password } }
  );
  try {
    const { stdout } = await run('docker', ['port', name, '5432/tcp']);
    const port = Number(/^127\.0\.0\.1:(\d+)$/.exec(stdout.trim())?.[1]);
    if (!port) throw new Error('Expected a loopback Postgres port');
    // Wait for the final TCP listener, not the initdb Unix socket.
    for (let attempt = 0; ; attempt++) {
      try {
        await run('docker', [
          'exec',
          name,
          'pg_isready',
          '-h',
          host,
          '-U',
          'postgres',
          '-d',
          'jovie_dev',
        ]);
        break;
      } catch (error) {
        if (attempt >= 40) throw error;
        await delay(250);
      }
    }
    const url =
      'postgresql://postgres:' +
      password +
      '@' +
      host +
      ':' +
      port +
      '/jovie_dev';
    const sql = postgres(url, { max: 1, onnotice: () => {} });
    try {
      await migrate(drizzle(sql), { migrationsFolder: 'drizzle/migrations' });
      await sql`INSERT INTO creator_profiles
        (creator_type, username, username_normalized, display_name, is_public)
        VALUES ('artist', 'demoartist', 'demoartist', 'Demo Artist', true)`;
    } finally {
      await sql.end();
    }
    bridge = await bridgeFor(port);
    const address = bridge.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected TCP bridge');
    return { url, bridgePort: address.port, close };
  } catch (error) {
    await close();
    throw error;
  }
}
