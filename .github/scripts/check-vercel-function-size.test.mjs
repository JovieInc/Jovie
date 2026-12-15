import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import {
  evaluateFunctions,
  measureFunctions,
} from './check-vercel-function-size.mjs';

const guardPath = '.github/scripts/check-vercel-function-size.mjs';
const BYTES_PER_MB = 1024 * 1024;

function fixture() {
  const root = mkdtempSync(resolve(tmpdir(), 'vercel-function-size-'));
  const write = (path, bytes) => {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.alloc(bytes, 0x61));
    return target;
  };
  const config = (path, value) => {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(value));
    return target;
  };
  return { root, write, config };
}

test('counts the staged directory and the traced file map as one package', () => {
  const { root, write, config } = fixture();
  write('.vercel/output/functions/api/chat.func/index.js', 40);
  write('.vercel/output/functions/api/chat.func/node_modules/dep.js', 60);
  write('apps/web/lib/chat/video-playback.js', 100);
  config('.vercel/output/functions/api/chat.func/.vc-config.json', {
    runtime: 'nodejs24.x',
    filePathMap: {
      'apps/web/lib/chat/video-playback.js':
        'apps/web/lib/chat/video-playback.js',
    },
  });

  const { functions } = measureFunctions(resolve(root, '.vercel/output'));
  assert.equal(functions.length, 1);
  assert.equal(functions[0].name, 'api/chat');
  assert.equal(functions[0].bytes, 200);
  rmSync(root, { recursive: true, force: true });
});

test('counts a file reachable both staged and traced only once', () => {
  const { root, write, config } = fixture();
  write('.vercel/output/functions/app/admin/ops.func/data.json', 128);
  config('.vercel/output/functions/app/admin/ops.func/.vc-config.json', {
    filePathMap: {
      'data.json': 'functions/app/admin/ops.func/data.json',
    },
  });

  const { functions } = measureFunctions(resolve(root, '.vercel/output'));
  assert.equal(functions[0].bytes, 128);
  rmSync(root, { recursive: true, force: true });
});

test('measures traced symlinks by their target, like the deployed package', () => {
  const { root, write, config } = fixture();
  const target = write('node_modules/.pnpm/dep/index.js', 512);
  const functions = resolve(root, '.vercel/output/functions/api/mail.func');
  mkdirSync(functions, { recursive: true });
  symlinkSync(target, resolve(functions, 'index.js'));
  config('.vercel/output/functions/api/mail.func/.vc-config.json', {
    filePathMap: {},
  });

  const measured = measureFunctions(resolve(root, '.vercel/output'));
  assert.equal(measured.functions[0].bytes, 512);
  rmSync(root, { recursive: true, force: true });
});

test('fails closed when a function reaches the limit', () => {
  const functions = [{ name: 'api/chat.func', bytes: 250 * BYTES_PER_MB }];
  assert.equal(
    evaluateFunctions(functions, { limitMb: 250 }).offenders.length,
    1
  );
  assert.equal(
    evaluateFunctions([{ name: 'api/chat.func', bytes: 249 * BYTES_PER_MB }], {
      limitMb: 250,
    }).offenders.length,
    0
  );
});

test('exits non-zero and names the offending function', () => {
  const { root, write, config } = fixture();
  write('.vercel/output/functions/api/chat.func/index.js', 4096);
  config('.vercel/output/functions/api/chat.func/.vc-config.json', {
    filePathMap: {},
  });
  const result = spawnSync(
    process.execPath,
    [guardPath, '--root', root, '--limit-mb', '0.001'],
    { encoding: 'utf8' }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /api\/chat\b/);
  rmSync(root, { recursive: true, force: true });
});

test('passes when every function is under the limit', () => {
  const { root, write, config } = fixture();
  write('.vercel/output/functions/api/chat.func/index.js', 1024);
  config('.vercel/output/functions/api/chat.func/.vc-config.json', {
    filePathMap: {},
  });
  const result = spawnSync(process.execPath, [guardPath, '--root', root], {
    encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  rmSync(root, { recursive: true, force: true });
});

test('--require fails closed when the artifact holds no functions', () => {
  const { root } = fixture();
  const required = spawnSync(
    process.execPath,
    [guardPath, '--root', root, '--require'],
    {
      encoding: 'utf8',
    }
  );
  assert.equal(required.status, 1);
  assert.match(required.stderr, /nothing was measured/);

  const optional = spawnSync(process.execPath, [guardPath, '--root', root], {
    encoding: 'utf8',
  });
  assert.equal(optional.status, 0, optional.stderr);
  rmSync(root, { recursive: true, force: true });
});
