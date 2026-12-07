import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { measureScreenshot } from '../../../.github/scripts/pr-visual-colour-lint.mjs';

const sharp = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
)('sharp');

/**
 * @typedef {{
 *   id: string,
 *   approved?: boolean,
 *   defect?: string,
 *   fill?: string,
 *   rectangles?: Array<[number, number, number, number, string]>
 * }} Scene
 */

// Synthetic scenes describe exact PNG geometry so fixtures are reproducible without
// storing duplicate binary assets. Coordinates are pixels in a 100 × 100 viewport.
/** @type {Scene[]} */
const scenes = [
  { id: 'dark-neutral', fill: '#131417' },
  { id: 'light-neutral', fill: '#F3F4F6' },
  { id: 'thin-accent-edge', rectangles: [[0, 0, 1, 100, '#11AFFF']] },
  { id: 'small-single-accent', rectangles: [[20, 20, 20, 20, '#8E56F5']] },
  { id: 'full-bleed-accent', fill: '#11AFFF', defect: 'large-chromatic-fill' },
  {
    id: 'two-accents-in-one-section',
    rectangles: [
      [0, 0, 40, 10, '#11AFFF'],
      [40, 0, 40, 10, '#F52BB5'],
    ],
    defect: 'multiple-material-accents',
  },
  {
    id: 'off-pack-hue',
    rectangles: [[20, 20, 20, 20, '#E9F500']],
    defect: 'off-pack-hue',
  },
  {
    id: 'large-inset-accent',
    rectangles: [[20, 20, 50, 40, '#8E56F5']],
    defect: 'large-chromatic-fill',
  },
  {
    id: 'disconnected-fills-cover-too-much',
    rectangles: [
      [0, 0, 30, 30, '#3FFA8B'],
      [35, 0, 30, 30, '#3FFA8B'],
      [70, 0, 30, 30, '#3FFA8B'],
    ],
    defect: 'chromatic-coverage',
  },
];

// Tim approvals and original image paths are recorded in the adjacent labels.jsonl.
// Decode the originals in memory without grading or recolouring them.
/** @type {Scene[]} */
const approved = [
  'desktop-profile-a3',
  'dial-final',
  'release-hero-square',
].map(id => ({
  id,
  approved: true,
}));

/** @param {Pick<Scene, "fill" | "rectangles">} scene */
async function syntheticPng({ fill = '#131417', rectangles = [] }) {
  const image = sharp({
    create: { width: 100, height: 100, channels: 3, background: fill },
  });
  const overlays = rectangles.map(([left, top, width, height, background]) => ({
    left,
    top,
    input: { create: { width, height, channels: 3, background } },
  }));
  return image.composite(overlays).png().toBuffer();
}

test('colour lint eval prints and pins the initial baseline', async t => {
  const counts = {
    truePositive: 0,
    falsePositive: 0,
    falseNegative: 0,
    trueNegative: 0,
  };
  const approvedFalseFailures = [];
  for (const scene of [...scenes, ...approved]) {
    const image = scene.approved
      ? await sharp(
          fileURLToPath(
            new URL(
              `../../screenshots/taste-labels/images/${scene.id}.jpg`,
              import.meta.url
            )
          )
        )
          .png()
          .toBuffer()
      : await syntheticPng(scene);
    const metrics = await measureScreenshot(image);
    const flagged = metrics.findings.length > 0;
    if (scene.defect) {
      counts[flagged ? 'truePositive' : 'falseNegative']++;
      assert.ok(metrics.findings.includes(scene.defect), scene.id);
    } else {
      counts[flagged ? 'falsePositive' : 'trueNegative']++;
      if (flagged && scene.approved) {
        approvedFalseFailures.push(scene.id);
        t.diagnostic(`${scene.id}: ${metrics.findings.join(', ')}`);
      }
      if (!scene.approved) assert.deepEqual(metrics.findings, [], scene.id);
    }

    if (scene.id === 'full-bleed-accent') {
      assert.equal(metrics.chromaticShare, 1);
      assert.equal(metrics.largestRegionShare, 1);
    }
    if (scene.id === 'thin-accent-edge') {
      assert.equal(metrics.distinctAccentHues, 1);
      assert.equal(metrics.largestRegionShare, 0.01);
    }
    if (scene.id === 'two-accents-in-one-section') {
      assert.equal(metrics.largestRegionShare, 0.04);
      assert.deepEqual(
        metrics.accentHues.map(({ name }) => name),
        ['ion', 'pulse']
      );
    }
  }

  const precision =
    counts.truePositive / (counts.truePositive + counts.falsePositive);
  const recall =
    counts.truePositive / (counts.truePositive + counts.falseNegative);
  t.diagnostic(
    `precision=${precision.toFixed(3)} recall=${recall.toFixed(3)} ${JSON.stringify(counts)}`
  );
  assert.deepEqual(
    { ...counts, approvedFalseFailures },
    {
      truePositive: 5,
      falsePositive: 2,
      falseNegative: 0,
      trueNegative: 5,
      approvedFalseFailures: ['desktop-profile-a3', 'release-hero-square'],
    }
  );
});

test('CLI reports nested captures and unreadable PNGs without changing the inputs', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pr-colour-lint-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const captures = join(temp, 'pr-visual-artifacts');
  const summary = join(temp, 'summary.md');
  await mkdir(join(captures, 'ios'), { recursive: true });
  const image = await syntheticPng({ fill: '#11AFFF' });
  const capture = join(captures, 'ios', 'fill.png');
  await writeFile(capture, image);
  await writeFile(join(captures, 'broken.png'), 'invalid PNG');
  await writeFile(join(captures, 'manifest.json'), '{}');

  execFileSync(
    process.execPath,
    [
      fileURLToPath(
        new URL(
          '../../../.github/scripts/pr-visual-colour-lint.mjs',
          import.meta.url
        )
      ),
    ],
    {
      env: {
        ...process.env,
        PR_VISUAL_OUT: captures,
        GITHUB_STEP_SUMMARY: summary,
      },
    }
  );

  const { screens } = JSON.parse(
    await readFile(join(captures, 'colour-lint.json'), 'utf8')
  );
  assert.deepEqual(
    screens.map(({ file }) => file),
    ['broken.png', 'ios/fill.png']
  );
  assert.ok(screens[0].error);
  assert.ok(screens[1].findings.includes('large-chromatic-fill'));
  assert.deepEqual(await readFile(capture), image);
  assert.equal(
    await readFile(join(captures, 'broken.png'), 'utf8'),
    'invalid PNG'
  );
  const markdown = await readFile(summary, 'utf8');
  assert.match(markdown, /broken\.png.*could not be analysed/);
  assert.match(markdown, /ios\/fill\.png.*largest fill 100\.00%/);
});
