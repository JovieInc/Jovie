import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { load } from 'js-yaml';

import {
  buildCommentBody,
  COMMENT_MARKER,
  MAX_NATIVE,
  MAX_ROUTES,
  runBuild,
  selectCaptures,
  selectNativeCaptures,
  takeCaptures,
  takeNativeCaptures,
} from './rendered-ui-comment.mjs';

const SHA = 'a'.repeat(40);
const BASE = {
  repo: 'JovieInc/Jovie',
  pr: 42,
  sha: SHA,
  branch: 'pr-visual-42',
  runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/123',
};

test('pairs phone and desktop captures by route, in manifest order', () => {
  const manifest = {
    captures: [
      { route: '/pricing', path: 'pricing-desktop.png' },
      { route: '/', path: 'home-mobile.png' },
      { route: '/pricing', path: 'pricing-mobile.png' },
      { route: '/', path: 'home-desktop.png' },
    ],
  };
  const { shown, hidden } = selectCaptures(manifest, () => true);
  assert.equal(hidden, 0);
  assert.deepEqual(shown, [
    {
      stem: 'pricing',
      route: '/pricing',
      desktop: 'pricing-desktop.png',
      mobile: 'pricing-mobile.png',
    },
    {
      stem: 'home',
      route: '/',
      mobile: 'home-mobile.png',
      desktop: 'home-desktop.png',
    },
  ]);
});

test('drops paths outside the capture naming scheme and missing files', () => {
  const manifest = {
    captures: [
      { route: '/a', path: '../secret-desktop.png' },
      { route: '/b', path: 'nested/b-desktop.png' },
      { route: '/c', path: 'c-desktop.PNG' },
      { route: '/d', path: 'd-tablet.png' },
      { route: '/e', path: 'e-desktop.png' },
      { route: '/f', path: 'f-mobile.png' },
      { path: 42 },
      null,
    ],
  };
  const { shown } = selectCaptures(manifest, file => file !== 'f-mobile.png');
  assert.deepEqual(
    shown.map(entry => entry.stem),
    ['e']
  );
});

test('never lets an untrusted route reach the comment', () => {
  const manifest = {
    captures: [
      { route: '/ok `](https://evil.example) @team', path: 'ok-desktop.png' },
    ],
  };
  const { shown } = selectCaptures(manifest, () => true);
  assert.equal(shown[0].route, '/ok');
  const body = buildCommentBody({ ...BASE, shown, hidden: 0 });
  assert.doesNotMatch(body, /evil|@team/);
});

test('caps the routes shown and reports the rest', () => {
  const captures = Array.from({ length: MAX_ROUTES + 3 }, (_, i) => ({
    route: `/r${i}`,
    path: `r${i}-desktop.png`,
  }));
  const { shown, hidden } = selectCaptures({ captures }, () => true);
  assert.equal(shown.length, MAX_ROUTES);
  assert.equal(hidden, 3);
  const body = buildCommentBody({ ...BASE, shown, hidden });
  assert.match(body, /3 more screens in the \[capture run\]/);
});

test('handles a manifest with no capture list', () => {
  assert.deepEqual(
    selectCaptures({}, () => true),
    { shown: [], hidden: 0 }
  );
  assert.deepEqual(
    selectCaptures(null, () => true),
    { shown: [], hidden: 0 }
  );
});

test('builds inline images on the image branch, pinned to the head', () => {
  const shown = [
    { route: '/', mobile: 'home-mobile.png', desktop: 'home-desktop.png' },
  ];
  const body = buildCommentBody({ ...BASE, shown, hidden: 0 });
  assert.ok(body.startsWith(COMMENT_MARKER));
  assert.match(
    body,
    new RegExp(`raw/pr-visual-42/${SHA}/home-mobile\\.png" width="240"`)
  );
  assert.match(
    body,
    new RegExp(`raw/pr-visual-42/${SHA}/home-desktop\\.png" width="600"`)
  );
  assert.match(body, /`aaaaaaa`/);
  assert.match(body, /updates on every push/);
});

test('refuses malformed inputs', () => {
  const shown = [];
  for (const bad of [
    { repo: 'no slash' },
    { pr: 0 },
    { sha: 'abc' },
    { branch: 'main' },
    { runUrl: 'https://evil.example/actions/runs/1' },
  ]) {
    assert.throws(() =>
      buildCommentBody({ ...BASE, ...bad, shown, hidden: 0 })
    );
  }
});

test('runBuild writes the body and the file list from an extracted dir', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rendered-ui-'));
  writeFileSync(join(dir, 'home-mobile.png'), 'x');
  writeFileSync(join(dir, 'home-desktop.png'), 'x');
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      captures: [
        { route: '/', path: 'home-mobile.png' },
        { route: '/', path: 'home-desktop.png' },
      ],
    })
  );
  const outBody = join(dir, 'body.md');
  const outFiles = join(dir, 'files.txt');
  const result = runBuild({
    dir,
    repo: BASE.repo,
    pr: '42',
    sha: SHA,
    branch: BASE.branch,
    'run-url': BASE.runUrl,
    'out-body': outBody,
    'out-files': outFiles,
  });
  assert.equal(result.shown.length, 1);
  assert.match(readFileSync(outBody, 'utf8'), /home-desktop\.png/);
  assert.equal(
    readFileSync(outFiles, 'utf8'),
    'home-mobile.png\nhome-desktop.png\n'
  );
});

test('runBuild writes nothing when there is no manifest or no capture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rendered-ui-'));
  const args = {
    dir,
    'out-body': join(dir, 'b.md'),
    'out-files': join(dir, 'f.txt'),
  };
  const empty = { shown: [], hidden: 0, native: [], nativeRest: [] };
  assert.deepEqual(runBuild(args), empty);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ captures: [] }));
  writeFileSync(
    join(dir, 'native-manifest.json'),
    JSON.stringify({ nativeCaptures: [] })
  );
  assert.deepEqual(runBuild(args), empty);
});

test('picks native screens only when the file is the screen id and exists', () => {
  const manifest = {
    sourceSha: SHA,
    nativeCaptures: [
      {
        screen: 'ios-library-photos',
        device: 'iPhone 17 Pro',
        screenshot: 'ios-library-photos.png',
      },
      { screen: 'ios-shell', device: 'iPhone 17 Pro', screenshot: 'other.png' },
      { screen: 'ios-chat', device: 'iPhone', screenshot: 'ios-chat.png' },
      {
        screen: '../x',
        device: 'iPhone',
        screenshot: '../ios-x.png',
      },
      {
        screen: 'mac-approval-home',
        device: 'Mac `](https://evil.example) @team',
        screenshot: 'mac-approval-home.png',
      },
      {
        screen: 'ios-library-photos',
        device: 'iPhone 16',
        screenshot: 'ios-library-photos.png',
      },
      null,
    ],
  };
  const { native, nativeRest } = selectNativeCaptures(
    manifest,
    file => file !== 'ios-chat.png'
  );
  assert.deepEqual(nativeRest, []);
  assert.deepEqual(native, [
    {
      screen: 'ios-library-photos',
      device: 'iPhone 17 Pro',
      file: 'ios-library-photos.png',
    },
    {
      screen: 'mac-approval-home',
      device: 'Mac',
      file: 'mac-approval-home.png',
    },
  ]);
  assert.deepEqual(
    selectNativeCaptures(null, () => true),
    {
      native: [],
      nativeRest: [],
    }
  );
});

test('shows eight native screens and links every other one', () => {
  const nativeCaptures = Array.from({ length: MAX_NATIVE + 2 }, (_, i) => ({
    screen: `ios-s${i}`,
    device: 'iPhone 17 Pro',
    screenshot: `ios-s${i}.png`,
  }));
  const { native, nativeRest } = selectNativeCaptures(
    { nativeCaptures },
    () => true
  );
  assert.equal(native.length, MAX_NATIVE);
  assert.deepEqual(
    nativeRest.map(({ file }) => file),
    ['ios-s8.png', 'ios-s9.png']
  );
  const body = buildCommentBody({
    ...BASE,
    shown: [],
    hidden: 0,
    native: [
      native[0],
      {
        screen: 'mac-approval-home',
        device: 'Mac',
        file: 'mac-approval-home.png',
      },
    ],
    nativeRest,
  });
  assert.match(body, /`ios-s0` on iPhone 17 Pro/);
  assert.match(
    body,
    new RegExp(`raw/pr-visual-42/${SHA}/ios-s0\\.png" width="240"`)
  );
  assert.match(
    body,
    new RegExp(`raw/pr-visual-42/${SHA}/mac-approval-home\\.png" width="600"`)
  );
  assert.match(
    body,
    new RegExp(
      `Also: \\[ios-s8\\]\\(\\S+raw/pr-visual-42/${SHA}/ios-s8\\.png\\), \\[ios-s9\\]`
    )
  );
});

test('runBuild publishes every native screen, with no web captures', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rendered-ui-native-'));
  const screens = Array.from({ length: 11 }, (_, n) => `ios-s${n}`);
  for (const name of screens) writeFileSync(join(dir, `${name}.png`), 'x');
  writeFileSync(
    join(dir, 'native-manifest.json'),
    JSON.stringify({
      sourceSha: SHA,
      nativeCaptures: screens.map(name => ({
        screen: name,
        device: 'iPhone 17 Pro',
        screenshot: `${name}.png`,
      })),
    })
  );
  const outBody = join(dir, 'body.md');
  const outFiles = join(dir, 'files.txt');
  const result = runBuild({
    dir,
    repo: BASE.repo,
    pr: '42',
    sha: SHA,
    branch: BASE.branch,
    'run-url': BASE.runUrl,
    'out-body': outBody,
    'out-files': outFiles,
  });
  assert.equal(result.shown.length, 0);
  assert.equal(result.native.length, MAX_NATIVE);
  assert.match(readFileSync(outBody, 'utf8'), /ios-s10\.png/);
  assert.equal(
    readFileSync(outFiles, 'utf8'),
    `${screens.map(name => `${name}.png`).join('\n')}\n`
  );
});

test('takeNativeCaptures keeps native PNGs and renames the manifest', () => {
  const from = mkdtempSync(join(tmpdir(), 'rendered-ui-native-from-'));
  const dir = join(
    mkdtempSync(join(tmpdir(), 'rendered-ui-native-kept-')),
    'kept'
  );
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('x'),
  ]);
  writeFileSync(join(from, 'manifest.json'), '{}');
  writeFileSync(join(from, 'ios-library-photos.png'), png);
  writeFileSync(join(from, 'mac-approval-home.png'), 'not a png');
  writeFileSync(join(from, 'home-desktop.png'), png);
  writeFileSync(join(from, 'android-home.png'), png);
  const kept = takeNativeCaptures({ from, dir });
  assert.deepEqual(kept, ['ios-library-photos.png', 'native-manifest.json']);
  assert.deepEqual(readdirSync(dir).sort(), [
    'ios-library-photos.png',
    'native-manifest.json',
  ]);
});

test('takeNativeCaptures keeps the manifest however many screens there are', () => {
  const from = mkdtempSync(join(tmpdir(), 'rendered-ui-native-many-'));
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  writeFileSync(join(from, 'manifest.json'), '{}');
  // Every native name sorts before manifest.json, so a full folder dropped it.
  for (let i = 0; i < 160; i += 1) {
    writeFileSync(join(from, `ios-screen-${i}.png`), png);
  }
  const kept = takeNativeCaptures({ from, dir: join(from, 'kept') });
  assert.equal(kept.filter(name => name === 'native-manifest.json').length, 1);
  assert.equal(kept.length, 121);
});

test('takeCaptures keeps only flat manifest and real capture PNGs', () => {
  const from = mkdtempSync(join(tmpdir(), 'rendered-ui-from-'));
  const dir = join(mkdtempSync(join(tmpdir(), 'rendered-ui-kept-')), 'kept');
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('x'),
  ]);
  writeFileSync(join(from, 'manifest.json'), '{}');
  writeFileSync(join(from, 'home-desktop.png'), png);
  writeFileSync(join(from, 'home-mobile.png'), 'not a png');
  writeFileSync(join(from, 'trace.zip'), 'zip');
  writeFileSync(join(from, 'Home-desktop.png'), png);
  mkdirSync(join(from, 'nested-desktop.png'));
  symlinkSync(join(from, 'home-desktop.png'), join(from, 'link-mobile.png'));
  writeFileSync(
    join(from, 'big-mobile.png'),
    Buffer.concat([png, Buffer.alloc(8 * 1024 * 1024)])
  );
  const kept = takeCaptures({ from, dir });
  assert.deepEqual(kept, ['home-desktop.png', 'manifest.json']);
  assert.deepEqual(readdirSync(dir).sort(), [
    'home-desktop.png',
    'manifest.json',
  ]);
});

test('capture lookup defers on quota and surfaces unexpected API errors', t => {
  const dir = mkdtempSync(join(tmpdir(), 'rendered-ui-lookup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputFile = join(dir, 'output');
  const workflow = load(
    readFileSync(
      new URL('../workflows/rendered-ui-comment.yml', import.meta.url),
      'utf8'
    )
  );
  const { run } = workflow.jobs.post.steps.find(step => step.id === 'find');
  const fakeApi = `
    node() {
      case "$7" in
        */pulls/*)
          if [ "$PR_STATUS" != 0 ]; then return "$PR_STATUS"; fi
          printf 'open\\t%s\\n' "$HEAD_SHA"
          ;;
        *artifacts\\?name=pr-visual-ios-*)
          if [ "$NATIVE_STATUS" != 0 ]; then return "$NATIVE_STATUS"; fi
          printf '%s\\n' "$NATIVE"
          ;;
        */artifacts\\?*)
          if [ "$ARTIFACT_STATUS" != 0 ]; then return "$ARTIFACT_STATUS"; fi
          printf '%s\\n' "$ARTIFACT"
          ;;
        *) return 99 ;;
      esac
    }
  `;
  const none = 'artifact_id=\nnative_id=\n';
  for (const [
    prStatus,
    artifactStatus,
    artifact,
    nativeStatus,
    native,
    exit,
    output,
    written,
  ] of [
    [75, 99, '', 0, ' 0', 0, /deferred by GitHub API quota/, none],
    [0, 75, '', 0, ' 0', 0, /deferred by GitHub API quota/, none],
    [0, 0, '123 456', 75, '', 0, /deferred by GitHub API quota/, none],
    [1, 99, '', 0, ' 0', 1, /^$/, none],
    [0, 1, '', 0, ' 0', 1, /^$/, none],
    [0, 0, '123 456', 1, '', 1, /^$/, none],
    [0, 0, ' 0', 0, ' 0', 0, /No capture evidence on this run/, none],
    [0, 0, '123 456', 0, ' 0', 0, /^$/, `${none}artifact_id=123\n`],
    [0, 0, ' 0', 0, '789 1000', 0, /^$/, `${none}native_id=789\n`],
    [
      0,
      0,
      '123 456',
      0,
      '789 1000',
      0,
      /^$/,
      `${none}artifact_id=123\nnative_id=789\n`,
    ],
  ]) {
    writeFileSync(outputFile, '');
    const result = spawnSync('bash', ['-c', `${fakeApi}\n${run}`], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPO: BASE.repo,
        RUN_ID: '123',
        HEAD_SHA: SHA,
        PR_NUMBER: '42',
        GITHUB_OUTPUT: outputFile,
        PR_STATUS: String(prStatus),
        ARTIFACT_STATUS: String(artifactStatus),
        ARTIFACT: artifact,
        NATIVE_STATUS: String(nativeStatus),
        NATIVE: native,
      },
    });
    assert.equal(result.status, exit, result.stderr || result.stdout);
    assert.match(result.stdout, output);
    assert.equal(readFileSync(outputFile, 'utf8'), written);
  }
});
