import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkAspect } from './media-score.mjs';

const sharp = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
)('sharp');
const cli = fileURLToPath(new URL('./media-score.mjs', import.meta.url));

test('checks the selected exact ratio with integer arithmetic', () => {
  assert.equal(checkAspect(1200, 500, false).passed, true);
  assert.equal(checkAspect(1201, 500, false).passed, false);
  assert.equal(checkAspect(1200, 600, false).passed, false);
  assert.equal(checkAspect(1200, 600, true).passed, true);
  assert.equal(checkAspect(1200, 500, true).passed, false);
});

test('reports a passing still and rejects competing hues and orange after framing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'media-score-test-'));
  try {
    const out = join(root, 'reports');
    const fixtures = [
      {
        name: 'neutral',
        width: 120,
        colors: [[32, 32, 32]],
        aspect: true,
        chroma: true,
      },
      {
        name: 'two-hues',
        width: 120,
        colors: [
          [75, 105, 210],
          [160, 70, 155],
        ],
        aspect: true,
        chroma: false,
      },
      {
        name: 'orange',
        width: 120,
        colors: [[220, 120, 10]],
        aspect: true,
        chroma: false,
      },
      {
        name: 'wrong-frame',
        width: 119,
        colors: [[220, 120, 10]],
        aspect: false,
        chroma: undefined,
      },
    ];
    for (const { name, width, colors } of fixtures) {
      const pixels = Buffer.alloc(width * 50 * 3);
      for (let x = 0; x < width; x++) {
        const color = colors[Math.floor((x * colors.length) / width)];
        for (let y = 0; y < 50; y++) pixels.set(color, (y * width + x) * 3);
      }
      await sharp(pixels, { raw: { width, height: 50, channels: 3 } })
        .png()
        .toFile(join(root, `${name}.png`));
    }
    await symlink('neutral.png', join(root, 'alias.png'));
    const single = spawnSync(
      process.execPath,
      [cli, join(root, 'alias.png'), '--out', out],
      { encoding: 'utf8' }
    );
    assert.equal(single.status, 0, single.stderr);
    await rm(out, { recursive: true });

    const result = spawnSync(process.execPath, [cli, root, '--out', out], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    const alias = JSON.parse(
      await readFile(join(out, 'alias.png.json'), 'utf8')
    );
    assert.equal(alias.passed, true);
    for (const { name, aspect, chroma } of fixtures) {
      const report = JSON.parse(
        await readFile(join(out, `${name}.png.json`), 'utf8')
      );
      assert.equal(report.aspect.passed, aspect, name);
      assert.equal(report.chroma?.passed, chroma, name);
      const markdown = await readFile(join(out, `${name}.png.md`), 'utf8');
      assert.match(markdown, chroma ? /\*\*Pass\*\*/ : /\*\*Fail\*\*/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
