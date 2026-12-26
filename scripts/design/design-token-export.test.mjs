import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  approvedPalette,
  buildAll,
  buildColors,
  buildMarketing,
  colorToHex,
  compareSnapshot,
  flatExport,
  paletteProblems,
  SNAPSHOT_PATH,
  SYNC_BASELINE_PATH,
  ziawiMismatches,
} from './design-token-export.mjs';
import { marketingMismatches } from './design-token-marketing.mjs';

const root = join(import.meta.dirname, '../..');
const ziawi = JSON.parse(
  readFileSync(join(root, 'apps/web/design/ziawi-color-sot.json'), 'utf8')
);

test('committed Figma variable files match the generator output', () => {
  for (const [path, text] of Object.entries(buildAll())) {
    assert.equal(readFileSync(path, 'utf8'), text, path);
  }
});

test('approved palette is 25 names built from the ZiaWI file', () => {
  const approved = approvedPalette(ziawi);
  assert.equal(approved.length, 25);
  assert.deepEqual(approved.slice(0, 5), [
    'surface.canvas',
    'surface.shell',
    'surface.card',
    'surface.elevated',
    'surface.floating',
  ]);
  assert.ok(!approved.includes('surface.panel'));
  assert.ok(!approved.includes('surface.glass'));
  assert.deepEqual(
    approved.filter(n => /^accent\.[a-z]+$/.test(n)),
    ['ion', 'ultra', 'pulse', 'mint', 'orange', 'red'].map(r => `accent.${r}`)
  );
});

test('the export carries exactly the approved palette, no aliases', () => {
  const colors = buildColors(ziawi);
  const names = Object.keys(colors.light);
  assert.deepEqual(paletteProblems(names, approvedPalette(ziawi)), []);
  assert.deepEqual(Object.keys(colors.dark), names);
  for (const banned of [
    'card-alias',
    'surface.bgBase',
    'surface.surface0',
    'text.quaternary',
    'accent.aqua',
    'accent.gold',
    'accent.flare',
    'status.success',
  ]) {
    assert.ok(!names.includes(banned), banned);
  }
  assert.ok(!names.some(n => n.startsWith('feature.')));
});

test('CSS and ZiaWI agree on elevations and accents in both modes', () => {
  assert.deepEqual(ziawiMismatches(ziawi, buildColors(ziawi)), []);
});

test('dark values are the existing code values; light is read from the CSS', () => {
  const { light, dark } = buildColors(ziawi);
  assert.equal(dark['surface.canvas'], '#030406');
  assert.equal(dark['text.secondary'], '#a0a5af');
  assert.equal(dark['text.tertiary'], '#9da2ac');
  assert.equal(light['surface.canvas'], '#f3f4f6');
  assert.equal(light['text.secondary'], '#5a606a');
  assert.equal(light['accent.ion-soft'], '#11afff1f');
});

test('color conversion handles hex, rgba, oklch and lch', () => {
  assert.equal(colorToHex('#ABCDEF'), '#abcdef');
  assert.equal(colorToHex('rgba(168, 176, 195, 0.1)'), '#a8b0c31a');
  assert.equal(colorToHex('oklch(100% 0 0)'), '#ffffff');
  assert.equal(colorToHex('oklch(0% 0 0 / 5%)'), '#0000000d');
  assert.equal(colorToHex('lch(100% 0 0)'), '#ffffff');
  assert.throws(() => colorToHex('not a color'));
});

test('DTCG files nest color and dimension tokens', () => {
  const files = Object.fromEntries(
    Object.entries(buildAll()).map(([path, text]) => [
      path.endsWith('light.tokens.json') ? 'light' : 'dark',
      JSON.parse(text),
    ])
  );
  const { light, dark } = files;
  assert.equal(dark.surface.canvas.$value, '#030406');
  assert.equal(dark.surface.canvas.$type, 'color');
  assert.equal(light.surface.canvas.$value, '#f3f4f6');
  assert.equal(dark.accent.ion.$value, '#11afff');
  assert.equal(dark.radius.lg.$value, '12px');
  assert.equal(dark.size.row.dense.$value, '40px');
  for (const doc of [light, dark]) {
    for (const name of Object.keys(flatExport())) {
      const token = name.split('/').reduce((node, key) => node?.[key], doc);
      assert.ok(Object.hasOwn(token ?? {}, '$value'), name);
    }
  }
});

test('deliberate red: an off-palette color fails the palette cap', () => {
  const approved = approvedPalette(ziawi);
  const names = Object.keys(buildColors(ziawi).light);
  assert.match(
    paletteProblems([...names, 'surface.glass'], approved).join('\n'),
    /"surface\.glass" is not in the approved palette/
  );
  assert.match(
    paletteProblems([...names, 'accent.violet'], approved).join('\n'),
    /palette exports 26 colors; the approved list allows 25/
  );
  assert.deepEqual(paletteProblems(names.slice(0, -1), approved), []);
});

test('Figma snapshot: empty fails the sync check', () => {
  const empty = {
    figmaFileKeyEnv: 'JOVIE_FIGMA_FILE_KEY',
    variables: {},
  };
  assert.equal(compareSnapshot(empty, flatExport()).status, 'drift');
});

test('committed Figma snapshot matches the code export in the modes it holds', () => {
  const snapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));
  assert.equal(snapshot.figmaFileKeyEnv, 'JOVIE_FIGMA_FILE_KEY');
  assert.equal(JSON.stringify(snapshot).includes('figma.com/design/'), false);
  const baseline = JSON.parse(readFileSync(SYNC_BASELINE_PATH, 'utf8'));
  const result = compareSnapshot(snapshot, flatExport(), baseline);
  assert.deepEqual(result.findings, []);
  assert.equal(result.status, 'in-sync');
});

test('Figma snapshot: matching passes, drift fails (deliberate red)', () => {
  const flat = flatExport();
  const snapshot = {
    figmaFileKeyEnv: 'JOVIE_FIGMA_FILE_KEY',
    variables: structuredClone(flat),
  };
  assert.equal(compareSnapshot(snapshot, flat).status, 'in-sync');

  snapshot.variables['surface/canvas'].values.dark = '#ff0000';
  delete snapshot.variables['text/primary'];
  snapshot.variables['surface/glass'] = {
    type: 'color',
    values: { light: '#ffffff', dark: '#000000' },
  };
  const { status, findings, warnings } = compareSnapshot(snapshot, flat);
  assert.equal(status, 'drift');
  assert.equal(findings.length, 3);
  assert.ok(warnings.some(w => w.includes('text/primary')));
  const dark = {
    figmaFileKeyEnv: 'JOVIE_FIGMA_FILE_KEY',
    modes: ['dark'],
    variables: structuredClone(flat),
  };
  dark.variables['text/disabled'].values.dark = '#000000';
  assert.equal(
    compareSnapshot(dark, flat, { modes: ['light'], variables: [] }).findings
      .length,
    1
  );
});

test('Figma sync baseline must shrink when a gap closes', () => {
  const flat = flatExport();
  const snapshot = {
    figmaFileKeyEnv: 'JOVIE_FIGMA_FILE_KEY',
    modes: ['light', 'dark'],
    variables: flat,
  };
  const baseline = { modes: ['light'], variables: ['space/4'] };
  assert.deepEqual(compareSnapshot(snapshot, flat, baseline).findings, [
    'remove resolved mode from figma-sync-baseline.json: light',
    'remove resolved variable from figma-sync-baseline.json: space/4',
  ]);
  assert.deepEqual(compareSnapshot(snapshot, flat).warnings, []);
});

test('--check fails for a new variable missing from Figma and passes after its removal', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'figma-sync-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const script = 'scripts/design/design-token-export.mjs';
  const codeTokens = 'design.tokens.json';
  for (const path of [
    script,
    'scripts/design/design-token-marketing.mjs',
    'scripts/design/figma-snapshot-check.mjs',
    'apps/web/styles/design-system.css',
    'apps/web/design/ziawi-color-sot.json',
    'docs/design/figma/figma-sync-baseline.json',
    'docs/design/figma/figma-variables.snapshot.json',
    codeTokens,
  ]) {
    mkdirSync(dirname(join(fixture, path)), { recursive: true });
    copyFileSync(join(root, path), join(fixture, path));
  }
  mkdirSync(join(fixture, 'docs/design/figma/generated'));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: fixture,
      encoding: 'utf8',
    });
  const path = join(fixture, codeTokens);
  const tokens = JSON.parse(readFileSync(path, 'utf8'));
  tokens.space['fixture-gap'] = { $type: 'dimension', $value: '99px' };
  writeFileSync(path, JSON.stringify(tokens));

  const generated = run();
  assert.equal(generated.status, 0, generated.stderr);
  const red = run('--check');
  assert.equal(red.status, 1, red.stderr);
  assert.match(red.stderr, /new missing Figma variable: space\/fixture-gap/);
  assert.doesNotMatch(red.stderr, /stale or missing/);

  delete tokens.space['fixture-gap'];
  writeFileSync(path, JSON.stringify(tokens));
  const regenerated = run();
  assert.equal(regenerated.status, 0, regenerated.stderr);
  const green = run('--check');
  assert.equal(green.status, 0, green.stderr);
});

test('grid keeps its density ladder and table modes share canonical geometry', () => {
  const flat = flatExport();
  const px = name => flat[name].values.dark;
  assert.equal(px('grid/row-compact'), 36);
  assert.equal(px('grid/row-default'), 40);
  assert.equal(px('grid/row-comfortable'), 44);
  assert.equal(px('size/row/dense'), 40);
  assert.equal(flat['size/row/dense'].values.light, 40);
  assert.deepEqual(flat['size/row/compact'], {
    type: 'float',
    values: { light: 40, dark: 40 },
  });
  assert.deepEqual(flat['size/row/list'], {
    type: 'float',
    values: { light: 40, dark: 40 },
  });
  assert.equal(px('grid/cell-padding-x'), 12);
  assert.equal(px('grid/avatar'), 24);
  assert.equal(px('grid/status-dot'), 8);
  assert.equal(typeof px('radius/sm'), 'number');
  assert.equal(flat['surface/canvas'].type, 'color');
});

test('marketing convergence tokens exist with the stated values', () => {
  const m = buildMarketing(ziawi);
  assert.equal(m['marketing.accent.ion'], undefined);
  assert.equal(m['mk.content-max'].value, '1248px');
  assert.equal(m['mk.gutter-desktop'].value, '96px');
  assert.equal(m['mk.header-height'].value, '64px');
  assert.equal(m['mk.wordmark-height'].value, '24px');
  assert.equal(m['mk.hit-target'].value, '44px');
  assert.equal(m['mk.section-gap'].value, '128px');
  assert.equal(m['mk.closing-gap'].value, '160px');
  assert.equal(m['mk.aspect-cinema-2-1'].value, 2);
  assert.equal(m['mk.aspect-cinema-2-40'].value, 2.4);
  assert.equal(m['glow.dot-size'].value, '6px');
  for (const r of ziawi.marketingAccents.roles) {
    for (const part of ['edge', 'bloom', 'halo']) {
      assert.equal(m[`glow.${r}.${part}`].type, 'color', `${r} ${part}`);
    }
  }
  assert.deepEqual(marketingMismatches(ziawi, m), []);
});

test('glow bloom alpha never exceeds the 0.25 cap', () => {
  const m = buildMarketing(ziawi);
  assert.ok(ziawi.glow.bloomAlphaMax <= 0.25);
  assert.ok(
    m['glow.bloom-alpha-default'].value <= m['glow.bloom-alpha-max'].value
  );
  for (const r of ziawi.marketingAccents.roles) {
    const hex = String(m[`glow.${r}.bloom`].value);
    assert.equal(hex.length, 9, `${r} bloom carries alpha`);
    assert.ok(Number.parseInt(hex.slice(7), 16) / 255 <= 0.25 + 0.005, r);
  }
  const bad = structuredClone(ziawi);
  bad.glow.bloomAlphaMax = 0.4;
  assert.match(marketingMismatches(bad, m).join('\n'), /exceeds the 0.25 cap/);
});

test('marketing group is emitted into both DTCG files', () => {
  for (const text of Object.values(buildAll())) {
    const doc = JSON.parse(text);
    assert.equal(doc.mk['content-max'].$value, '1248px');
    assert.equal(doc.marketing, undefined);
    assert.equal(doc.glow.ion.edge.$type, 'color');
    assert.equal(doc.text.display.$value, '80px');
  }
});
