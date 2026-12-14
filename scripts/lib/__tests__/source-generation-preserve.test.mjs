import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  captureBrowserBinding,
  captureGeneration,
  findNodeModulesDirs,
  MANIFEST_NAME,
  restoreGeneration,
  runSourceGenerationPreserveFromEnv,
} from '../source-generation-preserve.mjs';
import {
  fixture,
  transaction,
} from './source-guard-dependency-generation.test-support.mjs';

const DIGEST = 'a'.repeat(64);
const OTHER_DIGEST = 'b'.repeat(64);

for (const corrupt of [false, true]) {
  it(`older head without a generation helper uses ${corrupt ? 'reinstall on corruption' : 'the trusted restore'}`, t => {
    const f = fixture(t, write => write('pnpm-lock.yaml', 'changed lock\n'), {
      olderHead: true,
    });
    const helper = join(f.repo, 'scripts/lib/source-generation-preserve.mjs');
    const result = transaction(f, {
      beforeStep(id) {
        if (id === 'source_generation_preserve') assert.ok(existsSync(helper));
        if (id !== 'source_generation_restore') return;
        assert.equal(existsSync(helper), false);
        if (corrupt) {
          writeFileSync(helper, 'throw new Error("ran workspace helper");');
          writeFileSync(
            join(f.runner, 'source-generation-preserved', MANIFEST_NAME),
            '{'
          );
        }
      },
    });
    assert.equal(
      result.state.source_generation_preserve.outputs.captured,
      'true',
      result.text
    );
    assert.equal(result.failed, false, result.text);
    assert.equal(
      result.state.source_generation_restore.outputs.restored,
      String(!corrupt)
    );
    assert.equal(
      result.state.source_head_dependencies.outcome,
      corrupt ? 'success' : 'skipped'
    );
    assert.equal(result.state.source_head_browsers.outcome, 'success');
    assert.equal(result.state.source_guard_proof.outcome, 'success');
    assert.equal(f.git('rev-parse', 'HEAD'), f.head);
    if (corrupt) rmSync(helper);
    assert.equal(f.git('status', '--porcelain'), '');
  });
}

/** @type {{ root: string, workspace: string, preserveDir: string }} */
let dirs;

function seedWorkspace(workspace) {
  mkdirSync(join(workspace, 'node_modules/.pnpm'), { recursive: true });
  writeFileSync(
    join(workspace, 'node_modules/.pnpm/generation.txt'),
    'head-generation',
    'utf8'
  );
  mkdirSync(join(workspace, 'apps/web/node_modules'), { recursive: true });
  writeFileSync(
    join(workspace, 'apps/web/node_modules/marker.txt'),
    'web-head',
    'utf8'
  );
  writeFileSync(
    join(workspace, 'apps/web/package.json'),
    '{"name":"web"}',
    'utf8'
  );
}

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'source-generation-'));
  dirs = {
    root,
    workspace: join(root, 'workspace'),
    preserveDir: join(root, 'preserved'),
  };
  mkdirSync(dirs.workspace, { recursive: true });
  seedWorkspace(dirs.workspace);
});

afterEach(() => {
  rmSync(dirs.root, { recursive: true, force: true });
});

describe('findNodeModulesDirs', () => {
  it('finds the root and workspace generations but not nested store entries', () => {
    assert.deepEqual(findNodeModulesDirs(dirs.workspace).sort(), [
      'apps/web/node_modules',
      'node_modules',
    ]);
  });
});

describe('captureGeneration', () => {
  it('moves the generation out of the workspace and records the digest', () => {
    const result = captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      freeBytes: Number.POSITIVE_INFINITY,
    });

    assert.equal(result.captured, true, result.reason);
    assert.equal(existsSync(join(dirs.workspace, 'node_modules')), false);
    assert.equal(
      existsSync(join(dirs.workspace, 'apps/web/node_modules')),
      false
    );
    const manifest = JSON.parse(
      readFileSync(join(dirs.preserveDir, MANIFEST_NAME), 'utf8')
    );
    assert.equal(manifest.digest, DIGEST);
    assert.deepEqual(manifest.paths.sort(), [
      'apps/web/node_modules',
      'node_modules',
    ]);
  });

  it('refuses to capture without a digest so a restore can never guess', () => {
    const result = captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: '',
      freeBytes: Number.POSITIVE_INFINITY,
    });

    assert.equal(result.captured, false);
    assert.equal(existsSync(join(dirs.workspace, 'node_modules')), true);
  });

  it('refuses to capture when the disk cannot hold a parallel generation', () => {
    const result = captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      freeBytes: 1024,
    });

    assert.equal(result.captured, false);
    assert.match(result.reason, /free/);
    assert.equal(existsSync(join(dirs.workspace, 'node_modules')), true);
  });

  it('refuses to capture when there is no generation to preserve', () => {
    rmSync(join(dirs.workspace, 'node_modules'), {
      recursive: true,
      force: true,
    });
    rmSync(join(dirs.workspace, 'apps/web/node_modules'), {
      recursive: true,
      force: true,
    });
    const result = captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      freeBytes: Number.POSITIVE_INFINITY,
    });

    assert.equal(result.captured, false);
  });
});

describe('restoreGeneration', () => {
  function capture(extra = {}) {
    return captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      freeBytes: Number.POSITIVE_INFINITY,
      // Hermetic: the host's PLAYWRIGHT_BROWSERS_PATH (a baked image path that
      // may not exist on this machine) must not leak into the recorded binding.
      env: {},
      ...extra,
    });
  }

  it('restores the same generation in place of a merged install', () => {
    assert.equal(capture().captured, true);
    // The merged install writes a different tree at the same paths.
    mkdirSync(join(dirs.workspace, 'node_modules/.pnpm'), { recursive: true });
    writeFileSync(
      join(dirs.workspace, 'node_modules/.pnpm/generation.txt'),
      'merged',
      'utf8'
    );

    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
    });

    assert.equal(result.restored, true, result.reason);
    assert.equal(
      readFileSync(
        join(dirs.workspace, 'node_modules/.pnpm/generation.txt'),
        'utf8'
      ),
      'head-generation'
    );
    assert.equal(
      readFileSync(
        join(dirs.workspace, 'apps/web/node_modules/marker.txt'),
        'utf8'
      ),
      'web-head'
    );
  });

  it('falls back when the preserved generation is a different one', () => {
    assert.equal(capture().captured, true);
    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: OTHER_DIGEST,
    });

    assert.equal(result.restored, false);
    assert.match(result.reason, /does not match the source head digest/);
    assert.equal(existsSync(join(dirs.preserveDir, 'node_modules')), true);
  });

  it('falls back when the preserved tree is truncated', () => {
    assert.equal(capture().captured, true);
    rmSync(join(dirs.preserveDir, 'apps/web/node_modules'), {
      recursive: true,
      force: true,
    });

    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
    });

    assert.equal(result.restored, false);
    assert.match(result.reason, /missing or incomplete/);
  });

  it('falls back when the manifest is corrupt', () => {
    assert.equal(capture().captured, true);
    writeFileSync(join(dirs.preserveDir, MANIFEST_NAME), '{not json', 'utf8');

    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
    });

    assert.equal(result.restored, false);
    assert.match(result.reason, /no usable manifest/);
  });

  it('falls back when nothing was captured', () => {
    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
    });

    assert.equal(result.restored, false);
  });
});

describe('generation isolation', () => {
  it('keeps the saved generation outside the workspace so an install cannot mutate it', () => {
    const result = captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      freeBytes: Number.POSITIVE_INFINITY,
    });
    assert.equal(result.captured, true);

    // A merged install owns the workspace: it can create, rewrite and delete
    // anything there, and the preserved generation is unaffected.
    mkdirSync(join(dirs.workspace, 'node_modules/.pnpm'), { recursive: true });
    writeFileSync(
      join(dirs.workspace, 'node_modules/.pnpm/generation.txt'),
      'merged',
      'utf8'
    );
    rmSync(join(dirs.workspace, 'apps/web/node_modules'), {
      recursive: true,
      force: true,
    });

    assert.equal(
      readFileSync(
        join(dirs.preserveDir, 'node_modules/.pnpm/generation.txt'),
        'utf8'
      ),
      'head-generation'
    );
    assert.equal(
      readFileSync(
        join(dirs.preserveDir, 'apps/web/node_modules/marker.txt'),
        'utf8'
      ),
      'web-head'
    );
  });
});

describe('browser binding', () => {
  it('records nothing when no baked browser path is in play', () => {
    assert.deepEqual(captureBrowserBinding({}), { path: null, present: false });
  });

  it('falls back when the recorded browser path no longer resolves', () => {
    const browsers = join(dirs.root, 'browsers');
    mkdirSync(browsers, { recursive: true });
    const env = { PLAYWRIGHT_BROWSERS_PATH: browsers };

    assert.equal(
      captureGeneration({
        workspace: dirs.workspace,
        preserveDir: dirs.preserveDir,
        digest: DIGEST,
        env,
        freeBytes: Number.POSITIVE_INFINITY,
      }).captured,
      true
    );

    rmSync(browsers, { recursive: true, force: true });
    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
      env,
    });

    assert.equal(result.restored, false);
    assert.match(result.reason, /browser path no longer resolves/);
  });

  it('restores when the baked browser path still resolves', () => {
    const browsers = join(dirs.root, 'browsers');
    mkdirSync(browsers, { recursive: true });
    const env = { PLAYWRIGHT_BROWSERS_PATH: browsers };

    captureGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      digest: DIGEST,
      env,
      freeBytes: Number.POSITIVE_INFINITY,
    });

    const result = restoreGeneration({
      workspace: dirs.workspace,
      preserveDir: dirs.preserveDir,
      expectedDigest: DIGEST,
      env,
    });

    assert.equal(result.restored, true, result.reason);
    assert.equal(result.browsers, browsers);
  });
});

describe('runSourceGenerationPreserveFromEnv', () => {
  function entryEnv(extra = {}) {
    return {
      GITHUB_WORKSPACE: dirs.workspace,
      SOURCE_PRESERVE_DIR: dirs.preserveDir,
      SOURCE_EXPECTED_DIGEST: DIGEST,
      ...extra,
    };
  }

  it('never claims a capture without a preserve dir', async () => {
    const result = await runSourceGenerationPreserveFromEnv({
      GITHUB_WORKSPACE: dirs.workspace,
      SOURCE_PRESERVE_MODE: 'capture',
    });

    assert.equal(result.captured, false);
  });

  it('never claims a restore for an unknown mode', async () => {
    const result = await runSourceGenerationPreserveFromEnv(
      entryEnv({ SOURCE_PRESERVE_MODE: 'sideways' })
    );

    assert.equal(result.restored, false);
  });

  it('round-trips through the hosted entry and reports to GITHUB_OUTPUT', async () => {
    const outputFile = join(dirs.root, 'output.txt');
    writeFileSync(outputFile, '', 'utf8');

    const captured = await runSourceGenerationPreserveFromEnv(
      entryEnv({ SOURCE_PRESERVE_MODE: 'capture', GITHUB_OUTPUT: outputFile })
    );
    assert.equal(captured.captured, true);

    mkdirSync(join(dirs.workspace, 'node_modules/.pnpm'), { recursive: true });
    writeFileSync(
      join(dirs.workspace, 'node_modules/.pnpm/generation.txt'),
      'merged',
      'utf8'
    );

    const restored = await runSourceGenerationPreserveFromEnv(
      entryEnv({ SOURCE_PRESERVE_MODE: 'restore', GITHUB_OUTPUT: outputFile })
    );
    assert.equal(restored.restored, true);

    const outputs = readFileSync(outputFile, 'utf8');
    assert.match(outputs, /captured=true/);
    assert.match(outputs, /restored=true/);
  });
});
