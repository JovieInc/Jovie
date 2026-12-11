#!/usr/bin/env node
// One implementation per product surface (canon/ENGINEERING.md, "One surface
// per product"). Fails when an apps/* directory is unregistered, an
// 'independent' app has no justification, a forbidden parallel implementation
// (for example the JovieInc/ovie repo) is tracked, or a registry still lists a
// forbidden repository.
//
// Ovie is checked by behaviour, not by path (canon/PRODUCT.md "One Ovie: one
// deploy, many clients"). A path glob cannot see an Ovie surface that lives
// inside an ordinary app directory, which is how apps/ios shipped an
// admin-gated native Ovie workspace for weeks while canon said native Ovie
// screens were prohibited. Every app that renders or routes Ovie must declare
// an `ovie` role here, wherever it lives on disk.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SURFACES_SCHEMA = 'jovie-product-surfaces/v1';
const KINDS = new Set(['shell', 'deploy-boundary', 'wrapper', 'independent']);
const OVIE_ROLES = new Set(['deploy', 'door', 'client']);
const OVIE_DEPLOY_PATH = '/app/ov';

// Behavioural signals. 'native' means the app renders Ovie itself; 'route'
// means it navigates to the one deploy. Paths never decide which app an Ovie
// surface belongs to.
const SOURCE = /\.(swift|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const NOT_SOURCE =
  /(^|\/)(__tests__|tests?|fixtures?|__fixtures__|stories)(\/|$)|\.(test|spec|stories)\.[^/]+/;
const NATIVE_OVIE = /OVIE_APP_SHELL_WORKSPACE/;
const OVIE_ROUTE = /['"`]\/app\/ov(?:[/'"`]|$)/;

/** Which Ovie behaviour each app directory exhibits, by reading its sources. */
export function ovieSignals({ trackedFiles, readFile }) {
  const signals = {};
  for (const file of trackedFiles) {
    if (!SOURCE.test(file) || NOT_SOURCE.test(file)) continue;
    const dir = file.split('/').slice(0, 2).join('/');
    if (!dir.startsWith('apps/')) continue;
    const text = readFile(file);
    if (!text) continue;
    const native = file.endsWith('.swift')
      ? /\bcase\s+ovie\b/.test(text)
      : NATIVE_OVIE.test(text);
    const route = OVIE_ROUTE.test(text);
    if (!native && !route) continue;
    const signal = (signals[dir] ??= { native: [], route: [] });
    if (native) signal.native.push(file);
    if (route) signal.route.push(file);
  }
  return signals;
}

function auditOvieRoles(apps, problems) {
  const deploys = [];
  for (const [dir, entry] of Object.entries(apps)) {
    const signal = entry.ovie;
    const role = signal?.role;
    if (role !== undefined && !OVIE_ROLES.has(role)) {
      problems.push(
        `${dir}: ovie.role must be one of ${[...OVIE_ROLES].join(', ')} (see products.ovie.roles)`
      );
      continue;
    }
    if (role === 'client') {
      if (!signal.loads?.includes(OVIE_DEPLOY_PATH)) {
        problems.push(
          `${dir}: an Ovie client must set ovie.loads to the one deploy (${OVIE_DEPLOY_PATH})`
        );
      }
      if (!signal.authorization) {
        problems.push(
          `${dir}: an Ovie client must name its ovie.authorization (the deploy's server authorization)`
        );
      }
    }
    if (role === 'deploy') deploys.push(dir);
  }
  // One Ovie deploy has exactly one owner. A deploy boundary that re-exports
  // the owner's routes is the same deploy, so it names its owner instead of
  // standing in as a second one.
  const owners = deploys.filter(dir => !apps[dir]?.ovie?.boundaryOf);
  if (owners.length !== 1) {
    problems.push(
      owners.length === 0
        ? `ovie: no app owns the deploy; exactly one app declares ovie.role "deploy" without ovie.boundaryOf`
        : `ovie: ${owners.length} apps declare the deploy role (${owners.join(', ')}); one Ovie deploy serves ${OVIE_DEPLOY_PATH}`
    );
  }
  for (const dir of deploys) {
    const boundary = apps[dir].ovie.boundaryOf;
    if (!boundary) continue;
    if (!deploys.includes(boundary) || apps[boundary].ovie.boundaryOf) {
      problems.push(
        `${dir}: ovie.boundaryOf "${boundary}" is not the Ovie deploy owner; a deploy boundary must re-export exactly one owner`
      );
    }
  }
}

export function validateSurfaces({
  registry,
  appDirs,
  trackedFiles,
  readFile,
  signals = ovieSignals({ trackedFiles, readFile }),
}) {
  const problems = [];
  if (registry.schema !== SURFACES_SCHEMA) {
    problems.push(`schema must be ${SURFACES_SCHEMA}`);
  }
  const apps = registry.apps ?? {};
  for (const dir of appDirs) {
    const entry = apps[dir];
    if (!entry) {
      problems.push(
        `${dir} is not registered in canon/product-surfaces.json: extend the existing product shell, or register it with kind "independent" and a justification`
      );
      continue;
    }
    if (!KINDS.has(entry.kind)) {
      problems.push(`${dir}: kind must be one of ${[...KINDS].join(', ')}`);
    }
    if (entry.kind === 'independent' && !entry.justification) {
      problems.push(`${dir}: independent apps need a justification`);
    }
  }
  for (const dir of Object.keys(apps)) {
    if (!appDirs.includes(dir)) {
      problems.push(`${dir} is registered but no longer exists; remove it`);
    }
  }
  for (const [name, product] of Object.entries(registry.products ?? {})) {
    for (const pattern of product.forbiddenTrackedPaths ?? []) {
      const re = new RegExp(pattern);
      const hit = trackedFiles.find(file => re.test(file));
      if (hit) {
        problems.push(
          `${name}: parallel implementation tracked at ${hit} (matches ${pattern}); extend ${product.deploy ?? product.shell} instead`
        );
      }
    }
    for (const repo of product.forbiddenRepos ?? []) {
      for (const file of registry.registryFiles ?? []) {
        const text = readFile(file);
        if (text && text.toLowerCase().includes(repo.toLowerCase())) {
          problems.push(`${file} still lists retired repository ${repo}`);
        }
      }
    }
  }

  // Behaviour, not paths: an app that renders or routes Ovie declares its role.
  for (const [dir, signal] of Object.entries(signals)) {
    const entry = apps[dir];
    if (!entry) continue; // unregistered app is already reported above
    const role = entry.ovie?.role;
    const native = signal.native.length > 0;
    const route = signal.route.length > 0;
    if (!role) {
      problems.push(
        `${dir}: ${native ? `renders Ovie (${signal.native[0]})` : `routes Ovie (${signal.route[0]})`} but declares no ovie.role; register it as deploy, door or client in canon/product-surfaces.json`
      );
      continue;
    }
    if (role === 'client' && !native) {
      problems.push(
        `${dir}: declares ovie.role "client" but renders no native Ovie surface; drop to "door" or remove the role`
      );
    }
    if (role === 'door' && native) {
      problems.push(
        `${dir}: declares ovie.role "door" but renders Ovie natively at ${signal.native[0]}; doors only navigate to ${OVIE_DEPLOY_PATH}, so declare "client"`
      );
    }
    if (role === 'deploy' && !route) {
      problems.push(
        `${dir}: declares ovie.role "deploy" but routes no ${OVIE_DEPLOY_PATH} path`
      );
    }
  }
  for (const [dir, entry] of Object.entries(apps)) {
    if (entry.ovie?.role && !signals[dir]) {
      problems.push(
        `${dir}: declares ovie.role "${entry.ovie.role}" but shows no Ovie surface in its sources; remove the stale role`
      );
    }
  }
  auditOvieRoles(apps, problems);
  return problems;
}

function main() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const registry = JSON.parse(
    readFileSync(join(root, 'canon/product-surfaces.json'), 'utf8')
  );
  const appDirs = readdirSync(join(root, 'apps'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => `apps/${entry.name}`)
    .filter(dir =>
      execFileSync('git', ['ls-files', '--', dir], {
        maxBuffer: 256 * 1024 * 1024,
        cwd: root,
        encoding: 'utf8',
      }).trim()
    );
  const trackedFiles = execFileSync('git', ['ls-files'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\n')
    .filter(Boolean);
  const problems = validateSurfaces({
    registry,
    appDirs,
    trackedFiles,
    readFile: file =>
      existsSync(join(root, file))
        ? readFileSync(join(root, file), 'utf8')
        : '',
  });
  if (problems.length) {
    console.error(problems.map(p => `- ${p}`).join('\n'));
    process.exit(1);
  }
  console.log('product surfaces: ok');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
