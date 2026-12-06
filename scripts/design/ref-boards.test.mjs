// ci-lane: script-contract-node group=pen-draft-publish
import assert from 'node:assert/strict';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { boardSpec, buildCatalogBoards } from './ref-boards.mjs';

const requireFromWeb = createRequire(
  new URL('../../apps/web/package.json', import.meta.url)
);
const sharp = requireFromWeb('sharp');
const catalogFiles = new URL(
  '../../apps/web/screenshot-catalog/current/',
  import.meta.url
);
const spec = JSON.parse(
  await readFile(
    new URL('../../canon/design-refs/boards.json', import.meta.url),
    'utf8'
  )
);

test('spec covers the six core components with distinct reference candidates', async () => {
  const { boards } = boardSpec.parse(spec);
  assert.equal(boards.length, 6);
  for (const screenshot of new Set(boards.flatMap(board => board.catalog))) {
    await access(new URL(screenshot, catalogFiles));
  }
  for (const patch of [
    { penPattern: '[' },
    { catalog: ['../other.png'] },
    { refs: ['https://linear.app/'] },
    { refs: Array(3).fill('https://linear.app/') },
    { figmaNodes: [], figmaPages: [] },
    { id: spec.boards[1].id },
  ]) {
    const [first, ...rest] = spec.boards;
    assert.equal(
      boardSpec.safeParse({
        ...spec,
        boards: [{ ...first, ...patch }, ...rest],
      }).success,
      false
    );
  }
});

test('renders six catalog boards and records each image with its source', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'ref-boards-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const output = join(temporary, 'output');
  const catalog = join(temporary, 'catalog');
  await mkdir(catalog);
  for (const [index, screenshot] of [
    ...new Set(spec.boards.flatMap(board => board.catalog)),
  ].entries()) {
    const fixture = await sharp({
      create: {
        width: 320,
        height: 200,
        channels: 3,
        background: { r: index + 10, g: 40, b: 80 },
      },
    })
      .png()
      .toBuffer();
    await writeFile(join(catalog, screenshot), fixture);
  }
  const manifest = await buildCatalogBoards(output, catalog);
  const persisted = JSON.parse(
    await readFile(join(output, 'ref-boards.json'), 'utf8')
  );
  assert.deepEqual(persisted, manifest);
  assert.equal(manifest.boards.length, 6);

  for (const [index, board] of manifest.boards.entries()) {
    const png = await readFile(join(output, board.file));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 1720);
    assert.deepEqual(
      board.images.map(image => image.origin.split('/').at(-1)),
      spec.boards[index].catalog
    );
    for (const image of board.images) {
      assert.equal(image.source, 'code');
      assert.deepEqual(
        await readFile(join(output, image.file)),
        await readFile(join(catalog, image.origin.split('/').at(-1)))
      );
    }
  }
  await assert.rejects(buildCatalogBoards(output, catalog), { code: 'EEXIST' });
});
