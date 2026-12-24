#!/usr/bin/env node
// JOV-17792 — door registration check (new-only ratchet).
//
// Every door a user can reach (a route, a nav item, a command) resolves
// through the availability resolver (apps/web/lib/availability). Doors on main
// when the resolver landed are grandfathered in the frozen baseline; any door
// added since needs an entry in the door registry, where it ships hidden until
// the certification ledger certifies it. This check fails a PR that:
//
//   - adds a route page, nav item or command with no baseline or registry
//     entry (the message names the file and the registry to add it to);
//   - grows the baseline (it is frozen: new doors go in the registry);
//   - registers a launch/core route (sign-up, sign-in, checkout, billing),
//     which can never be hidden (contract §1.16, launch-core-flag-check.mjs);
//   - registers a route whose page does not gate on requireDoor().
//
// Computed against the merge base, so nothing already on main fails it. Reads
// sources with git only: no install, no TypeScript.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { routePath } from '../artist-launch-contract.mjs';
import { resolveBaseRef } from '../lib/git-base-ref.mjs';

export const SELF_PATH = 'scripts/company-guards/door-registration-check.mjs';
export const BASELINE_PATH =
  'apps/web/data/availability/availability-baseline.gen.json';
export const REGISTRY_PATH = 'apps/web/data/availability/door-registry.json';
export const NAV_SOURCES = Object.freeze([
  'apps/web/components/features/dashboard/dashboard-nav/config.ts',
  'apps/web/lib/app-shell/sidebar-ia.ts',
]);
export const COMMAND_SOURCE = 'apps/web/lib/commands/registry.ts';
/** Mirrors CORE_ROUTE_PATHS in apps/web/lib/availability/core-doors.ts. */
export const CORE_ROUTE_PATHS = Object.freeze([
  '/signup',
  '/signin',
  '/onboarding/checkout',
  '/billing',
  '/app/settings/billing',
]);

const PAGE_FILE =
  /^apps\/web\/app\/.*\/page\.[jt]sx?$|^apps\/web\/app\/page\.[jt]sx?$/u;
const NAV_ID = /\bid:\s*'([a-z0-9]+(?:-[a-z0-9]+)*)'/gu;
const COMMAND_ID = /\b(?:skill|nav)\(\s*'([A-Za-z0-9-]+)'/gu;
const ISSUE = /^[A-Z]+-\d+$/u;

export function isCoreRoute(path) {
  return CORE_ROUTE_PATHS.some(
    core => path === core || path.startsWith(`${core}/`)
  );
}

function routeKey(path) {
  const trimmed = path.replace(/\/+$/u, '');
  return `route:${trimmed === '' ? '/' : trimmed}`;
}

function idsIn(text, pattern) {
  return [...(text ?? '').matchAll(pattern)].map(match => match[1]);
}

/**
 * The door-bearing sources of one tree. `read(path)` returns file text or
 * null; `files` lists the tree's paths.
 */
export function snapshotTree({ files, read }) {
  const pages = new Map();
  for (const file of files) {
    if (PAGE_FILE.test(file)) pages.set(routeKey(routePath(file)), file);
  }
  const nav = new Map();
  for (const file of NAV_SOURCES) {
    for (const id of idsIn(read(file), NAV_ID))
      if (!nav.has(id)) nav.set(id, file);
  }
  const commands = new Map(
    idsIn(read(COMMAND_SOURCE), COMMAND_ID).map(id => [id, COMMAND_SOURCE])
  );
  const baselineText = read(BASELINE_PATH);
  const registryText = read(REGISTRY_PATH);
  const registry = registryText ? JSON.parse(registryText) : {};
  return {
    pages,
    nav,
    commands,
    baseline: new Set(
      Object.keys(baselineText ? (JSON.parse(baselineText).doors ?? {}) : {})
    ),
    registry: registry.doors ?? {},
    read,
  };
}

const REGISTRY_HINT = `add it to ${REGISTRY_PATH} under "doors" ({"issue": "JOV-…"}); it ships hidden until the certification ledger certifies it`;

/** Findings for a PR moving from `base` to `head` (both from snapshotTree). */
export function checkDoors(base, head, { bootstrap = false } = {}) {
  const findings = [];
  const known = door =>
    head.baseline.has(door) || Object.hasOwn(head.registry, door);
  const knownNav = id =>
    [...head.baseline, ...Object.keys(head.registry)].some(
      door => door.startsWith('nav:') && door.endsWith(`:${id}`)
    );

  for (const [door, file] of head.pages) {
    if (base.pages.has(door) || known(door)) continue;
    findings.push({
      file,
      door,
      message: `new route door ${door} has no registry entry: ${REGISTRY_HINT}`,
    });
  }
  for (const [id, file] of head.nav) {
    if (base.nav.has(id) || knownNav(id)) continue;
    findings.push({
      file,
      door: `nav:<surface>:${id}`,
      message: `new nav item "${id}" has no registry entry: register nav:<surface>:${id} (e.g. nav:sidebar-customer:${id}); ${REGISTRY_HINT}`,
    });
  }
  for (const [id, file] of head.commands) {
    const door = `command:${id}`;
    if (base.commands.has(id) || known(door)) continue;
    findings.push({
      file,
      door,
      message: `new command door ${door} has no registry entry: ${REGISTRY_HINT}`,
    });
  }
  if (!bootstrap) {
    for (const door of head.baseline) {
      if (base.baseline.has(door)) continue;
      findings.push({
        file: BASELINE_PATH,
        door,
        message: `the availability baseline is frozen and gained ${door}: move it to ${REGISTRY_PATH} under "doors"`,
      });
    }
  }
  for (const [door, entry] of Object.entries(head.registry)) {
    if (head.baseline.has(door)) {
      findings.push({
        file: REGISTRY_PATH,
        door,
        message: `${door} is grandfathered in the baseline; remove its registry entry`,
      });
    }
    if (!ISSUE.test(entry?.issue ?? '')) {
      findings.push({
        file: REGISTRY_PATH,
        door,
        message: `${door} needs a tracking "issue" (e.g. "JOV-123")`,
      });
    }
    if (!door.startsWith('route:')) continue;
    const path = door.slice('route:'.length);
    if (isCoreRoute(path)) {
      findings.push({
        file: REGISTRY_PATH,
        door,
        message: `${door} is a launch/core route (sign-up, sign-in, checkout, billing) and can never be hidden; remove its registry entry (contract §1.16)`,
      });
      continue;
    }
    const page = head.pages.get(door);
    if (page && !/\brequireDoor\(/u.test(head.read(page) ?? '')) {
      findings.push({
        file: page,
        door,
        message: `registered route ${door} must call await requireDoor(routeDoor('${path}')) from @/lib/availability/server so it renders not-found while hidden`,
      });
    }
  }
  return findings;
}

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function gitTree(rev) {
  const files = git(['ls-tree', '-r', '--name-only', rev, '--', 'apps/web'])
    .split('\n')
    .filter(Boolean);
  const read = path => {
    try {
      return git(['show', `${rev}:${path}`]);
    } catch {
      return null;
    }
  };
  return { files, read };
}

function workTree(root) {
  const files = git([
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    'apps/web',
  ])
    .split('\n')
    .filter(file => file && existsSync(join(root, file)));
  const read = path => {
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch {
      return null;
    }
  };
  return { files, read };
}

/**
 * [<base-ref>]  compare the working tree with its merge base (defaults to main)
 * [--json]      machine-readable findings
 *
 * Exit 0 clean, 1 findings, 2 usage or git failure (fails closed).
 */
export function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const positional = argv.find(arg => !arg.startsWith('--'));
  const baseName = positional ?? (process.env.GITHUB_BASE_REF || 'main');
  const ref = resolveBaseRef('.', baseName);
  if (!ref) {
    console.error(
      `::error::door-registration-check: cannot resolve diff base "${baseName}" — failing closed`
    );
    return 2;
  }
  const mergeBase = git(['merge-base', ref, 'HEAD']).trim();
  const baseTree = gitTree(mergeBase);
  const bootstrap = baseTree.read(SELF_PATH) === null;
  const findings = checkDoors(
    snapshotTree(baseTree),
    snapshotTree(workTree('.')),
    { bootstrap }
  );
  if (json) console.log(JSON.stringify({ findings }, null, 2));
  for (const finding of findings) {
    console.error(
      `::error file=${finding.file}::door-registration-check: ${finding.message}`
    );
  }
  console.log(
    `door-registration-check: ${findings.length ? 'FAIL' : 'ok'} (${findings.length} findings${bootstrap ? ', bootstrap: baseline growth allowed once' : ''})`
  );
  return findings.length ? 1 : 0;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  process.exit(main());
}
