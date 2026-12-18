// Minimal Agent Plugins 1.1 client used by the portable-hooks tests: follows
// spec §4.1, §7.3 and §9 (plugin-relative command, ${PLUGIN_ROOT} and
// ${PLUGIN_DATA} expansion in args only, plugin root as working directory,
// sanitized environment, strict output validation).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');
export const PLUGIN = realpathSync(
  resolve(import.meta.dirname, 'jovie-agent-policy')
);
export const SPEC = 'https://agent-plugins.org/schemas/1.1.0/';
export const readJson = path =>
  JSON.parse(readFileSync(join(PLUGIN, path), 'utf8'));

export function handlerFor(event) {
  const [handler] = readJson('hooks.json').hooks[event];
  return handler;
}

export function clientArgs({ mode, dataDir, policy, extra = [] } = {}) {
  const handler = handlerFor('PreToolUse');
  const pluginData = dataDir ?? mkdtempSync(join(tmpdir(), 'plugin-data-'));
  const args = (handler.args ?? []).map(arg =>
    arg
      .replaceAll('${PLUGIN_ROOT}', PLUGIN)
      .replaceAll('${PLUGIN_DATA}', pluginData)
  );
  if (mode) args[args.indexOf('--mode') + 1] = mode;
  if (policy) args[args.indexOf('--policy') + 1] = policy;
  return {
    command: resolve(PLUGIN, handler.command),
    args: [...args, ...extra],
    pluginData,
  };
}

export function runClient(
  event,
  { mode, raw, dataDir, policy, extra, path } = {}
) {
  const { command, args, pluginData } = clientArgs({
    mode,
    dataDir,
    policy,
    extra,
  });
  const result = spawnSync(command, args, {
    cwd: PLUGIN,
    env: {
      PATH: path ?? process.env.PATH,
      PLUGIN_ROOT: PLUGIN,
      PLUGIN_DATA: pluginData,
    },
    input: raw ?? `${JSON.stringify(event)}\n`,
    encoding: 'utf8',
    timeout: 10_000,
  });
  return { ...result, pluginData, decision: parseOutput(result) };
}

export function readLog(pluginData) {
  const file = join(pluginData, 'pre-tool-use.jsonl');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

// Spec §7.3.3 + §7.3.6: status 0 with only whitespace is no opinion; otherwise
// exactly one closed object. This handler may only deny.
export function parseOutput(result) {
  if (result.status !== 0) return { failed: true };
  if (result.stdout.trim() === '') return null;
  const value = JSON.parse(result.stdout);
  assert.equal(typeof value, 'object');
  assert.deepEqual(Object.keys(value).sort(), ['decision', 'reason']);
  assert.equal(value.decision, 'deny');
  assert.ok(typeof value.reason === 'string' && value.reason.length > 0);
  return value;
}

let seq = 0;
export function preToolUse(toolName, toolInput, profile) {
  seq += 1;
  return {
    hook_event_name: 'PreToolUse',
    session_id: 'session-portable-test',
    cwd: ROOT,
    tool_use_id: `tool-${seq}`,
    tool_name: toolName,
    tool_input: toolInput,
    ...(profile ? { tool_profile: profile } : {}),
  };
}
export const shell = command =>
  preToolUse(
    'RunCommand',
    { cmd: command },
    { name: 'shell', input: { command } }
  );
export const modify = operations =>
  preToolUse(
    'ApplyPatch',
    { patch: '...' },
    { name: 'file.modify', input: { operations } }
  );
export const read = path =>
  preToolUse('ReadFile', { path }, { name: 'file.read', input: { path } });
export const abs = path => join(ROOT, path);

export const DENY_SHELL = {
  'protected-branch-push': [
    'git push origin main',
    'git push --force origin main',
    'cd app && git push origin HEAD:main',
    'git -C repo push origin +master',
  ],
  'hook-bypass': [
    'git commit -m wip --no-verify',
    'git push --no-verify origin feature/x',
  ],
  'admin-merge': ['gh pr merge 12 --squash --admin'],
  'package-publish': ['npm publish', 'pnpm publish --access public'],
  'production-deploy': [
    'vercel deploy --prod',
    'npx vercel --prod',
    'vercel promote dpl_123',
    'wrangler deploy',
  ],
  'destructive-rm': ['rm -rf /', 'rm -rf ~', 'rm -rf "$HOME"', 'rm -rf .'],
  'raw-device-write': [
    'cat image > /dev/sda',
    'mkfs.ext4 /dev/sdb1',
    'dd if=image of=/dev/disk2',
  ],
};

export const BENIGN_SHELL = [
  'pnpm test 2> /dev/null',
  'git push -u origin fix-main-nav',
  'git push --force-with-lease origin feature/maintenance',
  'git commit -m "explain --no-verify policy in docs"',
  'rm -rf ./node_modules',
  'rm -rf "$HOME/.cache/turbo"',
  'vercel list',
  'vercel deploy',
  'npm run publish-docs',
  'gh pr merge 12 --squash --auto',
  'dd if=/dev/zero of=disk.img bs=1M count=1',
  'echo "never run rm -rf / here; npm publish"',
];

// Spec §7.3.2/§7.3.6: a nonzero exit, launch failure or client timeout is a
// handler failure with no decision. The client then follows its own failure
// policy: most fail open; Grok `failClosed` and Factory `onFailure: "block"`
// deny. Both are modelled here.
export function clientOutcome(result, failurePolicy) {
  const failed = result.error || result.signal || result.status !== 0;
  if (failed) return failurePolicy === 'closed' ? 'blocks' : 'fails-open';
  if (result.decision?.decision === 'deny') return 'denies';
  return 'no-opinion';
}

export function writePolicy(contents) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-'));
  const file = join(dir, 'policy.json');
  writeFileSync(file, contents);
  return file;
}

export function spawnStalled(mode, extra) {
  const { command, args, pluginData } = clientArgs({ mode, extra });
  return new Promise(resolvePromise => {
    const child = spawn(command, args, {
      cwd: PLUGIN,
      env: {
        PATH: process.env.PATH,
        PLUGIN_ROOT: PLUGIN,
        PLUGIN_DATA: pluginData,
      },
    });
    let stdout = '';
    child.stdout.on('data', d => {
      stdout += d;
    });
    const guard = setTimeout(() => child.kill('SIGKILL'), 10_000);
    child.on('exit', (status, signal) => {
      clearTimeout(guard);
      resolvePromise({
        status,
        signal,
        stdout,
        pluginData,
      });
    });
  });
}
