import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { blood, localPage, report } from './browser.mjs';
import { plan, retry } from './routing.mjs';

const web = resolve(import.meta.dirname, '../../apps/web');
const url = localPage(
  process.env.STORYBOOK_BASE_URL || 'http://127.0.0.1:6006'
);
const files = readdirSync(join(web, 'tests/e2e')).filter(file =>
  /^storybook-[\w-]+\.spec\.ts$/.test(file)
);
const { early, direct } = plan(
  files,
  process.argv.slice(2).map(file => basename(file))
);
const dir = mkdtempSync(join(tmpdir(), 'agent-screens-'));
const json = join(dir, 'results.json');
const require = createRequire(import.meta.url);
const cli = join(require.resolve('@playwright/test/package.json'), '../cli.js');

async function run(specs, endpoint) {
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    STORYBOOK_BASE_URL: url.href,
    JOVIE_STORYBOOK_MANUAL_AXE: '1',
  };
  if (endpoint)
    Object.assign(env, {
      NODE_OPTIONS: `--require="${join(import.meta.dirname, 'cdp.cjs')}"`,
      BLOOD_CDP: endpoint,
      PLAYWRIGHT_JSON_OUTPUT_FILE: json,
    });
  const child = spawn(
    process.execPath,
    [
      cli,
      'test',
      '--config=playwright.config.storybook.ts',
      '--workers=1',
      '--retries=0',
      '--update-snapshots=none',
      `--output=${dir}/artifacts`,
      ...(endpoint
        ? ['--reporter=json', '--timeout=12000', '--global-timeout=600000']
        : ['--reporter=line']),
      ...specs.map(file => `/${file.replaceAll('.', '\\.')}$`),
    ],
    { cwd: web, env, stdio: 'inherit' }
  );
  const [code] = await once(child, 'exit');
  return code ?? 1;
}

async function quick(child, endpoint) {
  child.stdout.resume();
  for (let i = 0; i < 25; i++) {
    if (child.exitCode !== null) throw new Error('browser-exited');
    const response = await fetch(`${endpoint}/json/version`, {
      signal: AbortSignal.timeout(200),
    }).catch(() => null);
    if (response?.ok) {
      const { webSocketDebuggerUrl } = await response.json();
      const path = new URL(webSocketDebuggerUrl).pathname;
      const code = await run(early, `ws://${new URL(endpoint).host}${path}`);
      return retry(early, JSON.parse(readFileSync(json, 'utf8')), code);
    }
    await delay(100);
  }
  throw new Error('cdp-timeout');
}

let switches = new Map();
try {
  if (early.length) {
    try {
      switches = await blood(url, ['serve', '--cdp', '--port', '9222'], quick);
    } catch (error) {
      switches = new Map(
        early.map(file => [file, error.code ?? error.message])
      );
    }
  }
  const chromium = [...direct, ...switches.keys()];
  process.exitCode = chromium.length ? await run(chromium) : 0;
  report({
    early: early.length,
    direct: direct.length,
    switches: switches.size,
    reasons: Object.fromEntries(switches),
    ok: !process.exitCode,
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
