import { spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, constants } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const WEB_TOOLS = [
  'next',
  'next-sitemap',
  'tsx',
  'vitest',
  'playwright',
  'lhci',
];

function commandOk(root, command, args, cwd = root) {
  return (
    spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_WORKSPACE: root },
      stdio: 'inherit',
    }).status === 0
  );
}

function webToolsReady(root) {
  for (const tool of WEB_TOOLS) {
    try {
      accessSync(
        join(root, 'apps/web/node_modules/.bin', tool),
        constants.X_OK
      );
    } catch {
      return false;
    }
  }
  return commandOk(
    root,
    process.execPath,
    [
      '-e',
      'const fromNext = require("node:module").createRequire(require.resolve("next/package.json")); fromNext("@next/swc-linux-" + process.arch + "-gnu");',
    ],
    join(root, 'apps/web')
  );
}

export function canReuseMergedPreparedWorkspace(root) {
  return (
    commandOk(root, process.execPath, [
      join(SCRIPT_ROOT, 'scripts/lib/ci-dependency-workspace.mjs'),
      'validate',
    ]) &&
    webToolsReady(root) &&
    commandOk(root, process.execPath, [
      join(SCRIPT_ROOT, 'scripts/lib/verify-patched-dependencies.mjs'),
    ])
  );
}

const root = process.env.GITHUB_WORKSPACE ?? process.cwd();
const reused = canReuseMergedPreparedWorkspace(root);
const line = `reuse=${reused ? 'true' : 'false'}\n`;
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
process.stdout.write(line);
