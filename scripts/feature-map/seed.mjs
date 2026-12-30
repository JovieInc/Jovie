#!/usr/bin/env node
// Bootstrap the feature map and gap baseline from the current tree.
// Agents maintain the map after this; the seed is not the long-term writer.

import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BASELINE_PATH,
  MAP_PATH,
  measureGaps,
  SCHEMA,
  walkProductFiles,
} from './lib.mjs';

const OWNER = '@itstimwhite';

const GROUPS = [
  {
    id: 'marketing',
    title: 'Marketing and public site',
    prefixes: [
      'apps/web/app/(home)/',
      'apps/web/app/(marketing)/',
      'apps/web/app/artists/',
      'apps/web/app/brand/',
      'apps/web/app/demo/',
      'apps/web/app/jovie/',
      'apps/web/app/waitlist/',
    ],
    routeRoots: [
      '(home)',
      '(marketing)',
      'artists',
      'brand',
      'demo',
      'jovie',
      'waitlist',
    ],
    testNeedles: ['marketing', 'homepage', 'waitlist'],
  },
  {
    id: 'auth',
    title: 'Auth and session return',
    prefixes: [
      'apps/web/app/(auth)/',
      'apps/web/app/@auth/',
      'apps/web/app/auth/',
      'apps/web/app/auth-return/',
      'apps/web/app/desktop-auth/',
      'apps/web/app/mobile-auth-return/',
      'apps/web/lib/auth/',
    ],
    routeRoots: [
      '(auth)',
      'auth',
      'auth-return',
      'desktop-auth',
      'mobile-auth-return',
    ],
    routePrefixes: [
      '/auth',
      '/auth-return',
      '/desktop-auth',
      '/mobile-auth-return',
      '/signin',
      '/signup',
    ],
    testNeedles: ['/auth/', 'golden-path-local-auth'],
    invariants: ['Better Auth only'],
  },
  {
    id: 'claim',
    title: 'Claim',
    prefixes: [
      'apps/web/app/claim/',
      'apps/web/lib/claim/',
      'apps/web/lib/leads/',
    ],
    routeRoots: ['claim'],
    testNeedles: ['claim'],
  },
  {
    id: 'smart-links',
    title: 'Smart links and short codes',
    prefixes: [
      'apps/web/app/l/',
      'apps/web/app/r/',
      'apps/web/app/s/',
      'apps/web/app/out/',
      'apps/web/app/go/',
    ],
    routeRoots: ['l', 'r', 's', 'out', 'go'],
    testNeedles: ['smart-link', '/l/'],
  },
  {
    id: 'onboarding-checkout',
    title: 'Onboarding and checkout',
    prefixes: ['apps/web/app/onboarding/', 'apps/web/lib/onboarding/'],
    routeRoots: ['onboarding'],
    testNeedles: ['onboarding', 'checkout'],
  },
  {
    id: 'billing',
    title: 'Billing and payments',
    prefixes: ['apps/web/app/billing/', 'apps/web/lib/billing/'],
    routeRoots: ['billing'],
    testNeedles: ['billing', 'stripe'],
  },
  {
    id: 'app-shell',
    title: 'Authenticated app shell',
    prefixes: ['apps/web/app/app/'],
    routeRoots: ['app'],
    routePrefixes: ['/app'],
    testNeedles: ['dashboard', 'app-shell'],
  },
  {
    id: 'profiles',
    title: 'Public profiles',
    prefixes: [
      'apps/web/app/[username]/',
      'apps/web/app/(profile-admission)/',
      'apps/web/app/(dynamic)/',
      'apps/web/app/u/',
      'apps/web/app/you/',
    ],
    routeRoots: ['[username]', '(profile-admission)', '(dynamic)', 'u', 'you'],
    routePrefixes: ['/you', '/u'],
    testNeedles: ['profile'],
  },
  {
    id: 'hud',
    title: 'HUD',
    prefixes: ['apps/web/app/hud/', 'apps/web/app/hud-tv/'],
    routeRoots: ['hud', 'hud-tv'],
    testNeedles: ['hud'],
  },
  {
    id: 'investor-portal',
    title: 'Investor portal',
    prefixes: ['apps/web/app/investor-portal/'],
    routeRoots: ['investor-portal'],
    testNeedles: ['investor'],
  },
  {
    id: 'api',
    title: 'HTTP API',
    prefixes: ['apps/web/app/api/'],
    routeRoots: ['api'],
    routePrefixes: ['/api'],
    testNeedles: ['/api/', 'tests/unit/api/'],
  },
];

function routesFromApp(root, routeRoots) {
  const routes = [];
  const walk = (dir, url) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (
        entry.name === 'page.tsx' ||
        entry.name === 'page.ts' ||
        entry.name === 'route.ts'
      ) {
        routes.push(url || '/');
      } else if (entry.isDirectory() && !entry.name.startsWith('_')) {
        const segment = entry.name.startsWith('(') ? '' : `/${entry.name}`;
        walk(join(dir, entry.name), `${url}${segment}`);
      }
    }
  };
  for (const routeRoot of routeRoots) {
    walk(
      join(root, 'apps/web/app', routeRoot),
      routeRoot.startsWith('(') ? '' : `/${routeRoot}`
    );
  }
  return [...new Set(routes)].sort().slice(0, 40);
}

function testsFor(files, needles) {
  return files
    .filter(file => file.startsWith('apps/web/tests/'))
    .filter(file => needles.some(needle => file.includes(needle)))
    .slice(0, 24);
}

function compactMap(map) {
  const features = map.features.map(feature => {
    const row = { ...feature };
    for (const key of [
      'routes',
      'routePrefixes',
      'prefixes',
      'files',
      'tests',
      'invariants',
    ]) {
      row[key] = row[key] ?? [];
    }
    return row;
  });
  return JSON.stringify({ ...map, features }, null, 2).replace(
    /\[\n(?:\s+"[^"]*",?\n)+?\s+\]/g,
    match => `[${match.slice(1, -1).trim().replace(/\n\s+/g, ' ')}]`
  );
}

export function seedMap(root = process.cwd()) {
  const files = walkProductFiles(root);
  const features = GROUPS.map(group => ({
    id: group.id,
    title: group.title,
    owner: OWNER,
    routes: routesFromApp(root, group.routeRoots),
    routePrefixes: [
      ...new Set(
        group.routePrefixes ??
          group.routeRoots.map(root =>
            root.startsWith('(') ? '/' : `/${root}`
          )
      ),
    ],
    prefixes: group.prefixes,
    files: [],
    tests: testsFor(files, group.testNeedles),
    invariants: group.invariants ?? [],
    revision: 1,
  }));
  const map = {
    schema: SCHEMA,
    updatedAt: '2026-12-30',
    features,
  };
  const gaps = measureGaps(map, files);
  return { map, gaps };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = process.cwd();
  const { map, gaps } = seedMap(root);
  writeFileSync(join(root, MAP_PATH), `${compactMap(map)}\n`);
  writeFileSync(
    join(root, BASELINE_PATH),
    `${JSON.stringify(gaps, null, 2)}\n`
  );
  console.log(
    JSON.stringify({
      features: map.features.length,
      gapKeys: Object.keys(gaps).length,
    })
  );
}
