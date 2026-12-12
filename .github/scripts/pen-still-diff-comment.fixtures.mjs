// Fixtures for the pen-still-diff comment suites: throwaway artifacts, a fake
// gh executable that records calls, and the generated-pixel triptych builder.
// Split from pen-still-diff-comment.test.mjs to stay under the size-500 guard.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encodePng,
  syntheticPair,
} from '../../scripts/invariants/pen-still-diff-lib.mjs';
import { COMMENT_MARKER } from './pen-still-diff-comment.mjs';

export function fixture(
  t,
  { body = `${COMMENT_MARKER}\n![sample](triptych.png)`, withImage = true } = {}
) {
  const dir = mkdtempSync(join(tmpdir(), 'pen-comment-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bodyFile = join(dir, 'comment.md');
  const image = join(dir, 'triptych.png');
  writeFileSync(bodyFile, body);
  if (withImage) writeFileSync(image, encodePng(syntheticPair().pen));
  return { pr: '12', repo: 'JovieInc/Jovie', bodyFile, image };
}

export const success = stdout => ({
  code: 0,
  stdout,
  stderr: '',
  deferred: false,
});

export function runCli(t, { mode = 'success', pr = '12', body = true } = {}) {
  const input = fixture(t);
  const dir = dirname(input.bodyFile);
  if (!body) rmSync(input.bodyFile);
  const callsFile = join(dir, 'calls.jsonl');
  writeFileSync(
    join(dir, 'gh'),
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.PEN_TEST_CALLS, JSON.stringify(args) + '\\n');
if (args.includes('--help')) { process.stdout.write('--attach <file>'); process.exit(0); }
if (args.includes('--body-file')) {
  const body = readFileSync(args[args.indexOf('--body-file') + 1], 'utf8');
  if (!args.includes('--attach') && body.includes('![')) throw new Error('broken fallback embed');
}
if (args[0] === 'pr' && (process.env.PEN_TEST_MODE === 'deny' ||
    (process.env.PEN_TEST_MODE === 'text-only' && args.includes('--attach')))) {
  process.stderr.write('permission denied; no comment was posted');
  process.exit(1);
}
if (args.includes('--paginate')) {
  process.stdout.write(JSON.stringify([{ id: 7, body: '<!-- pen-still-diff -->' }]));
}
`,
    { mode: 0o755 }
  );
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./pen-still-diff-comment.mjs', import.meta.url))],
    {
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        PR_NUMBER: pr,
        GITHUB_REPOSITORY: input.repo,
        PEN_STILL_OUT: dir,
        JOVIE_API_STATE_DIR: dir,
        GH_TOKEN: 'pen-still-test-token',
        PEN_TEST_CALLS: callsFile,
        PEN_TEST_MODE: mode,
      },
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const calls = existsSync(callsFile)
    ? readFileSync(callsFile, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line))
    : [];
  return { ...result, calls, dir };
}

// Integration fixtures are generated pixels only, never native/private stills.
export async function generatedArtifacts(t, count) {
  const input = fixture(t);
  const root = dirname(input.bodyFile);
  const { encodePng, syntheticPair } = await import(
    '../../scripts/invariants/pen-still-diff-lib.mjs'
  );
  const frames = Array.from({ length: count || 1 }, (_, index) => {
    const { pen } = syntheticPair();
    pen.data[0] ^= index * 31;
    const stillPath = `${index}.png`;
    writeFileSync(join(root, stillPath), encodePng(pen));
    return {
      sectionId: `fixture-${index}`,
      mode: 'dark',
      viewport: 1440,
      penNodeId: `fixture-${index}`,
      status: count ? 'active' : 'parked',
      stillPath,
      route: '/',
    };
  });
  const manifest = join(root, 'manifest.json');
  writeFileSync(
    manifest,
    JSON.stringify({ schema: 'pen-still-manifest/v1', frames })
  );
  const moduleUrl = new URL(
    '../../scripts/invariants/pen-still-diff.mjs',
    import.meta.url
  ).href;
  const script = `import { main } from ${JSON.stringify(moduleUrl)};
    import { readFileSync } from 'node:fs'; import { join } from 'node:path';
    await main(process.argv.slice(1), { root: ${JSON.stringify(root)},
      capture: async frame => ({ png: readFileSync(join(${JSON.stringify(root)}, frame.stillPath)) }) });`;
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      script,
      '--',
      '--manifest',
      manifest,
      '--out',
      root,
      '--base-url',
      'http://fixture.invalid',
    ],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  return input;
}

export function inspectPost(args) {
  const bodyFile = args[args.indexOf('--body-file') + 1];
  const body = readFileSync(bodyFile, 'utf8');
  const attachments = args.flatMap((arg, i) =>
    arg === '--attach' ? [args[i + 1].split('#')[0]] : []
  );
  const references = [...body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(match =>
    join(dirname(bodyFile), match[1])
  );
  assert.deepEqual(
    [...new Set(references)].sort(),
    [...attachments].sort(),
    'every embed must have exactly one matching attachment'
  );
  return { bodyFile, body, attachments };
}
