import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const requireWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const sharp = requireWeb('sharp');

const canonical = '/jovie-screen-fixture/screen-cert-release';
const legacy = '/r/screen-cert-release';
const title = 'Screen Cert Fixture Release';
const artist = 'Screen Cert Fixture';
const artwork = new URL(
  '../../apps/web/public/images/demo/artwork-1.png',
  import.meta.url
);
const providers = [
  ['Spotify', 'https://open.spotify.com/search/Screen%20Cert%20Fixture'],
  [
    'Apple Music',
    'https://music.apple.com/us/search?term=Screen%20Cert%20Fixture',
  ],
];
const widths = [240, 480];
const notFound = Buffer.from('Not found');

// The only publishable input is the repository's public screen-cert fixture.
// The replay has no credentials, deployment adapter or application fallback.
/** @param {boolean} withArtwork */
async function buildSnapshot(withArtwork) {
  const variants = withArtwork
    ? await Promise.all(
        widths.map(width =>
          sharp(artwork.pathname).resize(width, width).webp().toBuffer()
        )
      )
    : [];
  const links = providers
    .map(
      ([name, href]) =>
        `<li><a href="${href}" rel="noreferrer">${name}</a></li>`
    )
    .join('');
  const image = variants.length
    ? '<img alt="" width="240" height="240" src="ARTWORK-240.webp" srcset="ARTWORK-240.webp 240w, ARTWORK-480.webp 480w" sizes="240px">'
    : '';
  const source = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | ${artist}</title>
<link rel="canonical" href="https://jov.ie${canonical}">
<meta property="og:url" content="https://jov.ie${canonical}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${artist}">
${image ? '<meta property="og:image" content="https://jov.ieARTWORK-480.webp">' : ''}
<style>body{font:1rem system-ui;margin:2rem auto;padding:0 1rem;max-width:28rem}img{max-width:100%;height:auto}li{margin-block:1rem}</style>
</head><body><main>${image}<h1>${title}</h1><p>${artist}</p><ul>${links}</ul></main></body></html>`;
  const digest = createHash('sha256').update(source);
  for (const variant of variants) digest.update(variant);
  const revision = digest.digest('hex').slice(0, 24);
  const assetPrefix = `${canonical}/artwork/${revision}`;
  const files = new Map([
    [
      canonical,
      {
        body: Buffer.from(source.replaceAll('ARTWORK', assetPrefix)),
        type: 'text/html; charset=utf-8',
      },
    ],
  ]);
  for (const [index, variant] of variants.entries()) {
    files.set(`${assetPrefix}-${widths[index]}.webp`, {
      body: variant,
      type: 'image/webp',
    });
  }
  return { revision, files, assetPrefix };
}

/**
 * @param {string} provider
 * @param {number} dollarsPerMillionRequests
 * @param {number} dollarsPerGb
 */
async function replay(provider, dollarsPerMillionRequests, dollarsPerGb) {
  /** @type {Awaited<ReturnType<typeof buildSnapshot>> | undefined} */
  let snapshot;
  const server = createServer((request, response) => {
    const { pathname, search } = new URL(
      request.url ?? '/',
      'http://localhost'
    );
    const path = pathname.replace(/\/$/, '');
    // Require cache revalidation so a removed snapshot cannot be re-served by
    // this harness. Hosted cache purge and browser behavior need separate proof.
    response.setHeader('Cache-Control', 'no-cache');
    if (snapshot && path === legacy) {
      response.writeHead(307, { Location: canonical + search }).end();
      return;
    }
    const file = snapshot?.files.get(path);
    if (!snapshot || !file) {
      response.writeHead(404).end(notFound);
      return;
    }
    const etag = `"${snapshot.revision}"`;
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, { ETag: etag }).end();
      return;
    }
    response
      .writeHead(200, {
        'Content-Type': file.type,
        ETag: etag,
      })
      .end(file.body);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(undefined));
  });
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  /** @param {string} path */
  const request = path => fetch(origin + path, { redirect: 'manual' });
  try {
    const publishStart = performance.now();
    const published = await buildSnapshot(true);
    snapshot = published;
    const coldPublishMs = performance.now() - publishStart;
    const { revision, assetPrefix } = published;
    assert.equal((await buildSnapshot(true)).revision, revision);
    const assets = widths.map(width => `${assetPrefix}-${width}.webp`);
    const genuineViews = [
      [canonical, assets[0]],
      [canonical + '?utm_source=playlist', assets[1]],
      [
        legacy + '?utm_source=share',
        canonical + '?utm_source=share',
        assets[0],
      ],
    ];
    const anonymousRequests = [
      canonical,
      canonical + '?utm_source=preview',
      canonical + '?random=1',
      legacy,
      '/unknown/random',
      '/unknown/random?utm_source=noise',
    ];
    /** @type {Record<string, { requests: number, bytes: number }>} */
    const routes = {};
    /** @param {string[]} paths */
    async function measure(paths) {
      let bytes = 0;
      for (const path of paths) {
        const response = await request(path);
        const body = Buffer.from(await response.arrayBuffer());
        const route = path.split('?')[0];
        const row = (routes[route] ??= { requests: 0, bytes: 0 });
        row.requests++;
        row.bytes += body.length;
        bytes += body.length;
        if (route === legacy) {
          assert.equal(response.status, 307);
          assert.equal(
            response.headers.get('location'),
            canonical + new URL(origin + path).search
          );
        } else if (route === canonical) {
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('etag'), `"${revision}"`);
          assert.deepEqual(body, published.files.get(canonical)?.body);
        } else {
          assert.equal(response.status, assets.includes(route) ? 200 : 404);
        }
      }
      return bytes;
    }
    const viewRequests = genuineViews.flat();
    const viewBytes = await measure(viewRequests);
    const anonymousBytes = await measure(anonymousRequests);
    /** @param {string} path */
    const conditionalRequest = path =>
      fetch(origin + path, { headers: { 'If-None-Match': `"${revision}"` } });
    assert.equal(
      (await conditionalRequest(canonical + '?utm_campaign=changed')).status,
      304
    );
    const revokeStart = performance.now();
    snapshot = undefined;
    for (const path of [canonical, legacy, ...assets]) {
      const revoked = await request(path + '?utm_source=stale');
      assert.equal(revoked.status, 404);
      await revoked.arrayBuffer();
    }
    const revokedConditional = await conditionalRequest(canonical);
    assert.equal(revokedConditional.status, 404);
    await revokedConditional.arrayBuffer();
    const revokeThroughProbeMs = performance.now() - revokeStart;
    snapshot = await buildSnapshot(false);
    assert.notEqual(snapshot.revision, revision);
    const noArt = await conditionalRequest(canonical);
    assert.equal(noArt.status, 200);
    assert.doesNotMatch(await noArt.text(), /<img|og:image/);
    /**
     * @param {number} requests
     * @param {number} bytes
     * @param {number} scale
     */
    const cost = (requests, bytes, scale) =>
      ((requests * dollarsPerMillionRequests) / 1e6 +
        (bytes * dollarsPerGb) / 1e9) *
      scale;
    return {
      provider,
      revision,
      coldPublishMs,
      revokeThroughProbeMs,
      genuineViews: {
        count: genuineViews.length,
        requests: viewRequests.length,
        bytes: viewBytes,
      },
      anonymousRequests: {
        count: anonymousRequests.length,
        bytes: anonymousBytes,
      },
      routes,
      modeledUsdPerThousandViews: cost(
        viewRequests.length,
        viewBytes,
        1000 / genuineViews.length
      ),
      modeledUsdPerMillionAnonymousRequests: cost(
        anonymousRequests.length,
        anonymousBytes,
        1e6 / anonymousRequests.length
      ),
    };
  } finally {
    await new Promise((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve(undefined)))
    );
  }
}

// IAD1 public overage rates. Both passes serve the same bytes through the same
// local emulator. The cost functions model provider pricing, not invoices.
const vercel = await replay('Vercel static', 2, 0.15);
const cloudflare = await replay('Cloudflare static assets', 0, 0);
assert.equal(vercel.revision, cloudflare.revision);
assert.deepEqual(vercel.routes, cloudflare.routes);
console.log(JSON.stringify({ vercel, cloudflare }, null, 2));
