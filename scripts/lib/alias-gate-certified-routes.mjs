#!/usr/bin/env node
/**
 * Split the production public-profile alias perf gate into blocking and
 * warning routes (Tim 2026-10-31): a route blocks a release only when its
 * golden-path surface holds a current production certification. Which
 * surfaces are certified comes from the certification ledger
 * (GET /api/internal/ovie/golden-path-evidence, the same ledger the Ovie
 * certification inventory reads), never from a hand-kept list. As surfaces
 * certify the blocking set grows. Without a readable ledger, enforce every
 * mapped budget without claiming the surface is certified.
 *
 * Usage: node alias-gate-certified-routes.mjs <route-id>... < ledger-response.json
 * Prints GitHub output lines: blocking, warning, certification.
 */
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const CERTIFIED_SCHEMA = 'jovie.prod-golden-path-certified/v1';

/** Which golden-path surface (prod-golden-path-ledger.ts) owns each gate route. */
export const ALIAS_ROUTE_SURFACE = Object.freeze({
  'public-profile-listen': 'public-profile',
  'public-profile-music': 'public-profile',
  'public-profile-releases': 'public-profile',
  'public-profile-subscribe': 'public-profile',
  'public-profile-tip': 'public-profile',
  'public-profile-tour': 'public-profile',
});

export const CANONICAL_SHADOW_SAMPLE = Object.freeze({
  routeId: 'public-profile-listen',
  aliasPath: '/dualipa/listen',
  destination: '/dualipa?mode=listen',
  canonicalPath: '/dualipa',
  affordances: ['profile-primary-tab-releases', 'profile-primary-tab-listen'],
});

/** Parse the ledger response; anything unexpected certifies nothing. */
export function readCertifiedSurfaces(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { certification: 'unavailable', surfaces: new Set() };
  }
  if (
    !body ||
    body.schema !== CERTIFIED_SCHEMA ||
    !Array.isArray(body.certifiedSurfaces) ||
    !body.certifiedSurfaces.every(
      id => typeof id === 'string' && /^[a-z][a-z0-9-]*$/u.test(id)
    )
  ) {
    return { certification: 'unavailable', surfaces: new Set() };
  }
  return {
    certification: body.ledger === 'present' ? 'present' : 'missing',
    surfaces: new Set(body.certifiedSurfaces),
  };
}

export function splitAliasRoutes(routes, certifiedSurfaces) {
  const blocking = [];
  const warning = [];
  for (const route of routes) {
    const surface = ALIAS_ROUTE_SURFACE[route];
    if (!surface)
      throw new Error(`alias gate route ${route} has no golden-path surface`);
    (certifiedSurfaces.has(surface) ? blocking : warning).push(route);
  }
  return { blocking, warning };
}

const canonical = 'https://jov.ie';
const endpoint = '/api/internal/ovie/golden-path-evidence';

function request(origin) {
  const headers = ['authorization: Bearer ' + process.env.CRON_SECRET];
  if (origin !== canonical)
    headers.push(
      'x-vercel-protection-bypass: ' +
        process.env.PLAYWRIGHT_VERCEL_BYPASS_SECRET
    );
  // No redirects, credentials in argv, response bodies in logs or raw error text.
  const { status, stdout, stderr } = spawnSync(
    'curl',
    [
      '--disable',
      '--silent',
      '--fail',
      '--max-time',
      '8',
      '--header',
      '@-',
      '--write-out',
      '%{stderr}%{http_code}',
      origin + endpoint,
    ],
    {
      input: headers.join('\n') + '\n',
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }
  );
  return {
    text: status === 0 && stderr === '200' ? stdout : '',
    code: /^\d{3}$/u.test(stderr) ? stderr : 'transport',
  };
}

// Limit the step output to the schema and surface IDs. Never persist receipts.
export async function readAliasLedger(
  staged,
  read = request,
  pause = ms => sleep(ms)
) {
  if (
    staged &&
    !/^https:\/\/jovie-[a-z0-9-]+-jovie\.vercel\.app$/u.test(staged)
  )
    throw new Error('Invalid staged ledger origin');
  let ledger = 'unavailable';
  for (const delay of [0, 400, 1000]) {
    if (delay) await pause(delay);
    for (const origin of staged ? [staged, canonical] : [canonical]) {
      const { text, code } = read(origin);
      const { certification, surfaces } = readCertifiedSurfaces(text);
      if (certification === 'present')
        return {
          schema: CERTIFIED_SCHEMA,
          ledger: certification,
          certifiedSurfaces: [...surfaces],
        };
      ledger = certification;
      console.error(
        'Alias ledger read:',
        origin === canonical ? 'canonical' : 'staged',
        code,
        ledger
      );
    }
  }
  return ledger === 'missing'
    ? { schema: CERTIFIED_SCHEMA, ledger, certifiedSurfaces: [] }
    : null;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const routes = process.argv.slice(2);
  if (routes[0] === '--read') {
    const staged = routes[1];
    const result =
      process.env.CRON_SECRET &&
      (!staged || process.env.PLAYWRIGHT_VERCEL_BYPASS_SECRET)
        ? await readAliasLedger(staged)
        : null;
    process.stdout.write(JSON.stringify(result));
  } else {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const { certification, surfaces } = readCertifiedSurfaces(
      Buffer.concat(chunks).toString('utf8')
    );
    const { blocking, warning } = splitAliasRoutes(
      routes,
      certification === 'present'
        ? surfaces
        : new Set(Object.values(ALIAS_ROUTE_SURFACE))
    );
    process.stdout.write(
      `certification=${certification}\nblocking=${blocking.join(' ')}\nwarning=${warning.join(' ')}\n`
    );
  }
}
