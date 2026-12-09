import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { bump, latestInMajor, replaceVersion } from './node-runtime-bump.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const OLD_TAR = 'a'.repeat(64);
const NEW_TAR = 'b'.repeat(64);
const lookups = {
  tarballSha: async () => NEW_TAR,
  index: async () => [
    { version: 'v26.13.0' },
    { version: 'v24.23.1' },
    { version: 'v24.23.0' },
    { version: 'v24.22.2' },
  ],
};

const aliases = ['jovie', 'jovie-cli', 'jovie-mcp'];
const aliasManifest = name =>
  `packages/jovie-cli/npm-aliases/${name}/package.json`;

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'node-bump-'));
  const rule = '---\npaths: ["scripts/setup*"]\n---\n\nUse Node 24.22.2.\n';
  const files = {
    '.nvmrc': '24.22.2\n',
    ...Object.fromEntries(
      aliases.map(name => [
        aliasManifest(name),
        '{"engines":{"node":">=24.22.2"}}',
      ])
    ),
    'package.json': '{"engines":{"node":">=24.22.2 <25"}}\n',
    '.github/runner-image/Dockerfile': `ARG NODE_VERSION=24.22.2\nARG NODE_LINUX_X64_SHA256=${OLD_TAR}\n`,
    '.github/workflows/pr-conflict-handler.yml': `image: 'node@sha256:${'d'.repeat(64)}'\nNODE_VERSION: '24.22.2'\nNODE_LINUX_X64_SHA256: '${OLD_TAR}'\n`,
    'apps/web/tests/unit/ci/runner-setup-action.test.ts': `expect(x).toMatch(/v24\\.22\\.2/);\nexpect(y).toContain('${OLD_TAR}');\n`,
    '.claude/rules/environment.md': rule,
    'scripts/agent-context/rule-scopes.json': `{"bodySha256":"${sha('Use Node 24.22.2.\n')}"}\n`,
    'docs/REPOSITORY_SOURCES.md': `- .nvmrc (SHA-256 \`${sha('24.22.2\n')}\`)\n`,
    // Evidence that only quotes a version is history, not a pin.
    'docs/operations/evidence/run.jsonl': '{"node":"24.22.2"}\n',
  };
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}
const read = (root, file) => readFileSync(join(root, file), 'utf8');

test('replaceVersion swaps plain and regex-escaped forms, not longer numbers', () => {
  assert.equal(
    replaceVersion(
      'v24.22.2 24\\.22\\.2 124.22.2 24.22.21',
      '24.22.2',
      '24.23.0'
    ),
    'v24.23.0 24\\.23\\.0 124.22.2 24.22.21'
  );
});

test('latestInMajor ignores other majors and prereleases', () => {
  assert.equal(
    latestInMajor(
      [
        { version: 'v26.1.0' },
        { version: 'v24.9.0' },
        { version: 'v24.10.0' },
        { version: 'v24.11.0-rc.1' },
      ],
      24
    ),
    '24.10.0'
  );
});

test('--latest moves every pin consumer and carries fingerprints forward', async () => {
  const root = fixture();
  const result = await bump({ root, latest: true, lookups });
  assert.equal(result.from, '24.22.2');
  assert.equal(result.to, '24.23.1');
  assert.equal(read(root, '.nvmrc'), '24.23.1\n');
  for (const alias of aliases) {
    assert.equal(
      JSON.parse(read(root, aliasManifest(alias))).engines.node,
      '>=24.23.1'
    );
  }
  assert.match(read(root, 'package.json'), />=24\.23\.1 <25/);
  assert.equal(
    read(root, '.github/runner-image/Dockerfile'),
    `ARG NODE_VERSION=24.23.1\nARG NODE_LINUX_X64_SHA256=${NEW_TAR}\n`
  );
  assert.equal(
    read(root, '.github/workflows/pr-conflict-handler.yml'),
    `image: 'node@sha256:${'d'.repeat(64)}'\nNODE_VERSION: '24.23.1'\nNODE_LINUX_X64_SHA256: '${NEW_TAR}'\n`
  );
  const contract = read(
    root,
    'apps/web/tests/unit/ci/runner-setup-action.test.ts'
  );
  assert.match(contract, /v24\\\.23\\\.1/);
  assert.match(contract, new RegExp(NEW_TAR));
  assert.equal(
    read(root, 'scripts/agent-context/rule-scopes.json'),
    `{"bodySha256":"${sha('Use Node 24.23.1.\n')}"}\n`
  );
  assert.match(
    read(root, 'docs/REPOSITORY_SOURCES.md'),
    new RegExp(sha('24.23.1\n'))
  );
  assert.equal(
    read(root, 'docs/operations/evidence/run.jsonl'),
    '{"node":"24.22.2"}\n'
  );
});

test('a security release can bump without a matching Docker Hub runtime tag', async () => {
  const root = fixture();
  const unavailableDocker = {
    ...lookups,
    dockerDigest: async () => {
      throw new Error('Docker Hub manifest: HTTP 404');
    },
  };
  const { to, changed } = await bump({
    root,
    latest: true,
    lookups: unavailableDocker,
  });
  assert.equal(to, '24.23.1');
  assert.ok(changed.includes('.github/workflows/pr-conflict-handler.yml'));
});

test('an up-to-date pin changes nothing', async () => {
  const root = fixture();
  const result = await bump({ root, to: '24.22.2', lookups });
  assert.deepEqual(result.changed, []);
  assert.equal(read(root, '.nvmrc'), '24.22.2\n');
});

test('a new major is refused and left to the promotion path', async () => {
  const root = fixture();
  await assert.rejects(bump({ root, to: '26.13.0', lookups }), /new major/);
  assert.equal(read(root, '.nvmrc'), '24.22.2\n');
});

test('freshness workflow refreshes a conflicted generated PR in place', t => {
  const root = mkdtempSync(join(tmpdir(), 'node-pr-repair-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workflow = readFileSync(
    new URL('../.github/workflows/node-runtime-freshness.yml', import.meta.url),
    'utf8'
  );
  const publish = workflow
    .slice(workflow.indexOf('      - name: Generate Jovie Bot token'))
    .split('  skill-packs:')[0]
    .split('        run: |\n')[1];
  assert.ok(publish, 'expected the workflow to publish the generated fix');

  // Run the production Bash step with the observed conflicted PR response and
  // record the Git writes. The stub rejects a second PR creation.
  const head = 'a'.repeat(40);
  writeFileSync(
    join(root, 'node'),
    `#!/bin/bash
case "$*" in
  *'&state=all'*) printf '27391\\topen\\n' ;;
  *'pulls/27391'*) echo "${head}" ;;
  *) echo "Unexpected GitHub call: $*" >&2; exit 1 ;;
esac
`,
    { mode: 0o755 }
  );
  writeFileSync(
    join(root, 'git'),
    `#!/bin/bash
case "$*" in
  fetch*|config*|remote*|switch*|commit*) ;;
  'rev-parse FETCH_HEAD') echo "${head}" ;;
  'show -s --format=%s '*) echo 'build(node): move production Node to 24.23.0' ;;
  'show -s --format=%b '*) echo 'Generated by node-runtime-freshness.yml (https://github.com/JovieInc/Jovie/actions/runs/46593610806).' ;;
  push*) printf '%s\\n' "$*" >> "$PUSH_LOG" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 }
  );

  const pushLog = join(root, 'push.log');
  const result = spawnSync('bash', ['-c', publish], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${root}:${process.env.PATH}`,
      GH_TOKEN: 'fixture',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_REPOSITORY: 'JovieInc/Jovie',
      GITHUB_REPOSITORY_OWNER: 'JovieInc',
      FROM: '24.22.3',
      TO: '24.23.0',
      RUN_URL: 'https://github.com/JovieInc/Jovie/actions/runs/47994333138',
      PUSH_LOG: pushLog,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Regenerated conflicted PR #27391 from main/);
  assert.equal(
    readFileSync(pushLog, 'utf8').trim(),
    `push --force-with-lease=refs/heads/automation/node-24.23.0:${head} origin automation/node-24.23.0`
  );
});

test('freshness workflow checks main after a closed upgrade, without reopening it', t => {
  const root = mkdtempSync(join(tmpdir(), 'node-pr-closed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const publish = readFileSync(
    new URL('../.github/workflows/node-runtime-freshness.yml', import.meta.url),
    'utf8'
  )
    .split('      - name: Open or repair the pin PR')[1]
    .split('  skill-packs:')[0]
    .split('        run: |\n')[1];
  writeFileSync(
    join(root, 'node'),
    `#!/bin/bash
case "$*" in
  *'&state=all'*'@tsv'*) printf '27391\\tclosed\\n' ;;
  *'&state=all'*) echo 27391 ;;
  *'pulls/27391'*) ;;
  *'contents/.nvmrc?ref=main'*) echo "$MAIN_PIN" ;;
  *) echo "Unexpected GitHub call: $*" >&2; exit 2 ;;
esac
`,
    { mode: 0o755 }
  );
  writeFileSync(join(root, 'git'), '#!/bin/bash\nexit 2\n', { mode: 0o755 });
  const run = pin =>
    spawnSync('bash', ['-c', publish], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${root}:${process.env.PATH}`,
        GH_TOKEN: 'fixture',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_REPOSITORY: 'JovieInc/Jovie',
        GITHUB_REPOSITORY_OWNER: 'JovieInc',
        TO: '24.23.0',
        MAIN_PIN: pin,
      },
    });
  const stale = run('24.22.3');
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /closed.*main still pins Node 24\.22\.3/);
  const applied = run('24.23.0');
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /main already pins Node 24\.23\.0/);
  const superseded = run('24.24.0');
  assert.equal(superseded.status, 0, superseded.stderr);
  assert.match(superseded.stdout, /main already pins Node 24\.24\.0/);
});
