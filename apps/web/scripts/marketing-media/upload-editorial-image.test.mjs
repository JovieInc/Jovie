// @vitest-environment node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { test, vi } from 'vitest';
import {
  runUploadCommand,
  uploadEditorialImage,
} from './upload-editorial-image.mjs';

const key = 'marketing/editorial/hero/artist.webp';

async function candidate(background = '#202020', kind = 'photo') {
  const bytes = await sharp({
    create: { width: 24, height: 16, channels: 3, background },
  })
    .webp()
    .toBuffer();
  return {
    key,
    bytes,
    review: {
      schema: 'jovie.marketing-image/v1',
      kind,
      accent: 'ion',
      provenance: 'Jovie-owned original',
      reviewedBy: 'Editor',
      crop: { width: 24, height: 16 },
      sha256: createHash('sha256').update(bytes).digest('hex'),
    },
  };
}

test('dry run validates the candidate without writing to Blob', async () => {
  const write = vi.fn();
  assert.deepEqual(await uploadEditorialImage(await candidate(), write), {
    pathname: key,
    width: 24,
    height: 16,
  });
  assert.equal(write.mock.calls.length, 0);
});

test('an approved replacement uses the same public path and short cache TTL', async () => {
  const write = vi.fn();
  for (const background of ['#202020', '#404040']) {
    const image = await candidate(background);
    await uploadEditorialImage({ ...image, upload: true }, write);
    assert.deepEqual(write.mock.calls.at(-1), [
      key,
      image.bytes,
      {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60,
        contentType: 'image/webp',
      },
    ]);
  }
});

test('failed lint never writes to Blob', async () => {
  const write = vi.fn();
  const input = { ...(await candidate()), upload: true };
  await assert.rejects(
    uploadEditorialImage({ ...input, key: 'avatars/a.webp' }, write),
    /Blob key/
  );
  await assert.rejects(
    uploadEditorialImage(
      { ...input, bytes: Buffer.alloc(2 * 1024 * 1024 + 1) },
      write
    ),
    /2 MiB/
  );
  await assert.rejects(
    uploadEditorialImage({ ...input, review: {} }, write),
    /provenance/
  );
  await assert.rejects(
    uploadEditorialImage(
      { ...input, review: { ...input.review, sha256: 'old' } },
      write
    ),
    /SHA-256/
  );
  await assert.rejects(
    uploadEditorialImage(
      {
        ...input,
        review: { ...input.review, crop: { width: 25, height: 16 } },
      },
      write
    ),
    /approved crop/
  );
  await assert.rejects(
    uploadEditorialImage(
      { ...input, key: 'marketing/editorial/hero/a.png' },
      write
    ),
    /extension/
  );
  const orange = await candidate('#f08000', 'mood-plate');
  await assert.rejects(
    uploadEditorialImage({ ...orange, upload: true }, write),
    /orange-image/
  );
  assert.equal(write.mock.calls.length, 0);
});

test('CLI dry run validates the image and reports the approved dimensions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jovie-editorial-'));
  try {
    const { bytes, review } = await candidate();
    const image = join(directory, 'artist.webp');
    await writeFile(image, bytes);
    await writeFile(`${image}.meta.json`, JSON.stringify(review));
    const expected = { pathname: key, width: 24, height: 16 };
    await assert.rejects(runUploadCommand([]), /Usage/);
    assert.deepEqual(await runUploadCommand([key, image]), expected);
    const script = fileURLToPath(
      new URL('./upload-editorial-image.mjs', import.meta.url)
    );
    const run = spawnSync(process.execPath, [script, key, image], {
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), expected);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
