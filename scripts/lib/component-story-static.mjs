import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export function requireMatchingStoryIndex(planned, bundled) {
  const entries = planned?.entries;
  if (
    !entries ||
    typeof entries !== 'object' ||
    Array.isArray(entries) ||
    !Object.keys(entries).length ||
    planned.v !== 5 ||
    planned.v !== bundled?.v ||
    !isDeepStrictEqual(entries, bundled?.entries)
  )
    throw new Error('Static Storybook index does not match the capture plan');
}

/** @returns {Promise<{server: import('node:http').Server, port: number}>} */
export function serveStaticStoryPreview(root, port = 0) {
  const web = createRequire(
    new URL('../../apps/web/package.json', import.meta.url)
  );
  const storybook = createRequire(web.resolve('storybook/package.json'));
  const serve = storybook('sirv')(root, { extensions: [], etag: true });
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    serve(req, res, () => res.writeHead(404).end());
  });
  return new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Storybook server did not bind a TCP port'));
        return;
      }
      resolveListen({ server, port: address.port });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, first, second] = process.argv.slice(2);
  if (command === 'check-index') {
    requireMatchingStoryIndex(
      JSON.parse(readFileSync(first, 'utf8')),
      JSON.parse(readFileSync(second, 'utf8'))
    );
  } else if (command === 'serve') {
    const { port } = await serveStaticStoryPreview(first, Number(second));
    console.log(`Serving static Storybook on 127.0.0.1:${port}`);
  } else {
    throw new Error('Expected check-index or serve');
  }
}
