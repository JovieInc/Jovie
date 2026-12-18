import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openPins } from './pins.mjs';

export function proposalServer(store, { origin, login }) {
  if (
    !login ||
    new URL(origin).origin !== origin ||
    !origin.startsWith('https://')
  )
    throw new Error('Private HTTPS origin and reviewer login required');
  store.exportRules();
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    function send(status, body = Buffer.alloc(0), type = 'text/plain') {
      res.writeHead(status, { 'Content-Type': type });
      res.end(body);
    }
    try {
      if (
        req.headers['tailscale-user-login'] !== login ||
        req.headers.host !== new URL(origin).host
      )
        return send(403);
      const [, route, key] = req.url.split('/');
      if (req.method === 'GET') {
        if (route === 'proposal' || route === 'review.js') {
          const script = route === 'review.js';
          return send(
            200,
            readFileSync(
              new URL(
                script ? './review.js' : './proposal.html',
                import.meta.url
              )
            ),
            script ? 'text/javascript' : 'text/html; charset=utf-8'
          );
        }
        if (route === 'image') {
          const png = store.image(key);
          return png ? send(200, png, 'image/png') : send(404);
        }
        if (route === 'data') {
          const frame = decodeURIComponent(key);
          const current = store.latest(frame);
          return current
            ? send(
                200,
                Buffer.from(
                  JSON.stringify({ ...current, pins: store.list(frame) })
                ),
                'application/json'
              )
            : send(404);
        }
      }
      if (route !== 'data' || req.method !== 'POST') return send(404);
      if (
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403);
      if (store.atLimit()) return send(429);
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16000) return send(413);
      }
      return send(
        store.add(decodeURIComponent(key), JSON.parse(body)) ? 201 : 409
      );
    } catch {
      send(400);
    }
  });
}

if (import.meta.main) {
  const state =
    process.env.PEN_REVIEW_STATE ||
    join(homedir(), '.local/state/jovie-pen-review');
  const config = JSON.parse(
    readFileSync(join(state, 'private/review.json'), 'utf8')
  );
  proposalServer(openPins(state), config).listen(8767, '127.0.0.1');
}
