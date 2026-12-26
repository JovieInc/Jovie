// Golden Path alone needs to deliver the provider's original signed events in
// stages (invalid signature, grant, duplicate, partially processed retry).
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { type Emulators, startEmulators } from '../../emulate/kit';

async function run() {
  const receipts = new Map<string, string>();
  let kit: Emulators | undefined;
  const server = createServer(async (req, res) => {
    try {
      if (!kit) throw new Error('Not ready');
      const path = req.url ?? '';
      if (req.method === 'POST' && path === '/api/stripe/webhooks') {
        const payload = await text(req);
        const event = JSON.parse(payload);
        const signature = req.headers['stripe-signature'];
        const key = '/' + event.type + '/' + event.data.object.id;
        receipts.set(
          key,
          JSON.stringify({ eventId: event.id, payload, signature })
        );
        res.end();
        return;
      }
      if (req.headers.authorization !== 'Bearer ' + kit.env.STRIPE_SECRET_KEY) {
        res.writeHead(403).end();
        return;
      }
      if (req.method === 'GET' && receipts.has(path)) {
        res.end(receipts.get(path));
        receipts.delete(path);
        return;
      }
      // KIT has no events.list for portal sessions. Observe the actual SDK
      // response so the test can still prove customer, URL and return URL.
      if (!path.startsWith('/v1/')) {
        res.writeHead(404).end();
        return;
      }
      const upstream = await fetch(kit.url('stripe') + path, {
        method: req.method,
        redirect: 'error',
        headers: {
          authorization: req.headers.authorization,
          'content-type': 'application/x-www-form-urlencoded',
          ...(req.headers['idempotency-key']
            ? { 'idempotency-key': String(req.headers['idempotency-key']) }
            : {}),
        },
        body: req.method === 'POST' ? await text(req) : undefined,
      });
      const body = await upstream.text();
      if (upstream.ok && path === '/v1/billing_portal/sessions') {
        receipts.set('/portal/' + JSON.parse(body).id, body);
      }
      res
        .writeHead(upstream.status, { 'content-type': 'application/json' })
        .end(body);
    } catch {
      res.writeHead(502).end();
    }
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing delivery listener');
    const origin = 'http://127.0.0.1:' + address.port;
    kit = await startEmulators({
      services: ['stripe', 'resend'],
      appUrl: origin,
    });
    const child = spawn('bash', ['-e', '-o', 'pipefail', process.argv[2]], {
      env: { ...process.env, ...kit.env, GOLDEN_PATH_DELIVERIES: origin },
      stdio: 'inherit',
    });
    for (const signal of ['SIGINT', 'SIGTERM'] as const)
      process.once(signal, () => child.kill(signal));
    const [code] = await once(child, 'exit');
    process.exitCode = code ?? 1;
  } finally {
    server.close();
    server.closeAllConnections();
    await kit?.close();
  }
}
void run();
