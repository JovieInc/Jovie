import { spawn } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOLD_SCRIPT = resolve(
  import.meta.dirname,
  '../../../merge-group-failure-hold.mjs'
);
export const FAKE_GH_SOURCE = fileURLToPath(
  new URL('./failure-hold-fake-gh.mjs', import.meta.url)
);
export const AHEAD_LOGS = resolve(import.meta.dirname, 'ahead-attribution');

const sharedBin = mkdtempSync(join(tmpdir(), 'failure-hold-bin-'));
const fakeGhPath = join(sharedBin, 'gh');
writeFileSync(
  fakeGhPath,
  `#!/usr/bin/env bash\nexec node ${JSON.stringify(FAKE_GH_SOURCE)} "$@"\n`
);
chmodSync(fakeGhPath, 0o755);

const dirs = [];

export function cleanupFailureHoldCli() {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
  rmSync(sharedBin, { recursive: true, force: true });
}

/**
 * Run merge-group-failure-hold.mjs against a hermetic fake `gh`.
 * Async so describe.concurrent CLI cases can overlap under Aff load.
 */
export async function runFailureHoldCli(fixture, env = {}, args = []) {
  const dir = mkdtempSync(join(tmpdir(), 'failure-hold-cli-'));
  dirs.push(dir);
  const fixturePath = join(dir, 'fixture.json');
  const eventPath = join(dir, 'event.json');
  const outputPath = join(dir, 'output');
  const callsPath = join(dir, 'calls.jsonl');
  writeFileSync(fixturePath, JSON.stringify(fixture));
  writeFileSync(
    eventPath,
    JSON.stringify({
      repository: { full_name: fixture.repository ?? 'JovieInc/Jovie' },
      workflow_run: { id: fixture.run.id },
    })
  );
  writeFileSync(callsPath, '');

  /** @type {NodeJS.ProcessEnv} */
  const spawnEnv = {
    ...process.env,
    PATH: `${sharedBin}:${process.env.PATH}`,
    HOLD_TEST_FIXTURE: fixturePath,
    HOLD_TEST_CALLS: callsPath,
    GITHUB_OUTPUT: outputPath,
    ...env,
  };

  const result = await new Promise(resolveResult => {
    const child = spawn(
      process.execPath,
      [HOLD_SCRIPT, '--event-path', eventPath, ...args],
      {
        env: spawnEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
    });
    child.stderr.on('data', chunk => {
      stderr += chunk;
    });
    child.on('error', error => {
      resolveResult({ status: 1, stdout, stderr: `${stderr}${error.message}` });
    });
    child.on('close', status => {
      resolveResult({ status, stdout, stderr });
    });
  });

  let receipt = null;
  try {
    receipt = JSON.parse(result.stdout);
  } catch {
    receipt = null;
  }
  const calls = readFileSync(callsPath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));
  let output = '';
  try {
    output = readFileSync(outputPath, 'utf8');
  } catch {
    output = '';
  }
  return { ...result, receipt, calls, output, dir };
}
