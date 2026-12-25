import net from 'node:net';
import path from 'node:path';
import { neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { WebSocketServer } from 'ws';

export type StripeLedgerTarget = {
  url: string;
  mode: 'loopback' | 'certification';
};

export function resolveStripeLedgerTarget(
  env: NodeJS.ProcessEnv
): StripeLedgerTarget | null {
  const loopback = env.STRIPE_RECONCILIATION_TEST_DATABASE_URL?.trim();
  if (loopback) return { url: loopback, mode: 'loopback' };
  if (env.DB_CERTIFICATION !== 'true') return null;
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('Isolated Neon certification requires DATABASE_URL');
  }
  const parsed = new URL(databaseUrl);
  parsed.searchParams.delete('channel_binding');
  return { url: parsed.toString(), mode: 'certification' };
}

/** Migrate a loopback database and bridge the Neon driver to it. */
export async function openStripeLedgerDatabase(
  target: StripeLedgerTarget
): Promise<{ client: postgres.Sql; close: () => Promise<void> }> {
  const parsed = new URL(target.url);
  let bridge: WebSocketServer | undefined;
  if (target.mode === 'loopback') {
    if (
      parsed.hostname !== '127.0.0.1' ||
      !parsed.pathname.startsWith('/jovie_stripe_recon')
    ) {
      throw new Error('Disposable local database required');
    }
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    bridge = server;
    server.on('connection', (socket, request) => {
      const address = new URL(
        request.url ?? '/',
        'http://bridge'
      ).searchParams.get('address');
      const port = Number(address?.split(':')[1] ?? parsed.port ?? 5432);
      const tcp = net.connect(port, '127.0.0.1');
      socket.on('message', data => tcp.write(data as Buffer));
      tcp.on('data', data => socket.send(data));
      const close = () => {
        socket.close();
        tcp.destroy();
      };
      socket.on('close', close);
      socket.on('error', close);
      tcp.on('close', close);
      tcp.on('error', close);
    });
    await new Promise(resolve => server.once('listening', resolve));
    const { port } = server.address() as net.AddressInfo;
    neonConfig.wsProxy = (host, hostPort) =>
      `127.0.0.1:${port}/v1?address=${host}:${hostPort}`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  }
  if (target.mode === 'loopback') {
    // Drizzle replaces its client's date and JSON serializers, so it gets its own.
    const migrator = postgres(target.url, {
      max: 1,
      onnotice: () => undefined,
    });
    await migrate(drizzle(migrator), {
      migrationsFolder: path.join(process.cwd(), 'drizzle', 'migrations'),
    });
    await migrator.end();
  }
  const client = postgres(target.url, {
    max: 1,
    connect_timeout: 30,
    onnotice: () => undefined,
    ...(target.mode === 'certification' ? { ssl: 'require' } : {}),
  });
  return {
    client,
    close: async () => {
      await client.end();
      bridge?.close();
    },
  };
}
