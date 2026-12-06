import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { put } from '@vercel/blob';
import sharp from 'sharp';
import {
  analyzePixels,
  classifyPlate,
  SAMPLE_WIDTH,
} from '../../../../scripts/invariants/art-direction/images.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PIXELS = 4096 * 4096;
const FORMATS = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
};
const KEY =
  /^marketing\/editorial\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpe?g|png|webp)$/;

export async function uploadEditorialImage(
  { key, bytes, review, upload = false },
  write = put
) {
  if (!KEY.test(key) || key.length > 200) {
    throw new Error(
      'Use a lowercase marketing/editorial/ Blob key ending in jpg, jpeg, png, or webp.'
    );
  }
  if (bytes.length === 0 || bytes.length > MAX_BYTES) {
    throw new Error('The image must be between 1 byte and 2 MiB.');
  }
  if (
    review?.schema !== 'jovie.marketing-image/v1' ||
    !['photo', 'art', 'og', 'mood-plate'].includes(review.kind) ||
    review['generated-ui'] === true ||
    typeof review.provenance !== 'string' ||
    !review.provenance.trim() ||
    typeof review.reviewedBy !== 'string' ||
    !review.reviewedBy.trim()
  ) {
    throw new Error(
      'Record editorial approval and rights provenance in the image sidecar.'
    );
  }

  if (review.sha256 !== createHash('sha256').update(bytes).digest('hex')) {
    throw new Error('The sidecar SHA-256 does not match the reviewed image.');
  }

  const image = sharp(bytes, {
    limitInputPixels: MAX_PIXELS,
    failOn: 'warning',
  });
  const { format, width, height, orientation, pages } = await image.metadata();
  if (
    format !== FORMATS[extname(key)] ||
    pages > 1 ||
    (orientation && orientation !== 1)
  ) {
    throw new Error(
      'Export a single, correctly oriented image matching the Blob key extension.'
    );
  }
  if (width !== review.crop?.width || height !== review.crop?.height) {
    throw new Error(
      `Image dimensions ${width}×${height} differ from the approved crop.`
    );
  }

  // Decode the candidate even for photos and art, where palette approval is editorial.
  const { data, info } = await image
    .resize({ width: SAMPLE_WIDTH })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (review.kind === 'mood-plate') {
    const result = classifyPlate(
      key,
      analyzePixels(data, info.width, info.height),
      { missing: false, json: review }
    );
    const failures = [...result.hard, ...result.ids];
    if (failures.length) {
      throw new Error(`Editorial image lint failed: ${failures.join(', ')}`);
    }
  }

  if (!upload) return { pathname: key, width, height };
  return write(key, bytes, {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
    contentType: `image/${format}`,
  });
}

export async function runUploadCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { upload: { type: 'boolean', default: false } },
  });
  const [key, file] = positionals;
  if (positionals.length !== 2) {
    throw new Error(
      'Usage: upload-editorial-image.mjs [--upload] <blob-key> <image>'
    );
  }
  const review = JSON.parse(await readFile(`${file}.meta.json`, 'utf8'));
  const handle = await open(file);
  try {
    // Bound the read even if the candidate changes size during validation.
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        length,
        bytes.length - length
      );
      if (!bytesRead) break;
      length += bytesRead;
    }
    return await uploadEditorialImage({
      key,
      bytes: bytes.subarray(0, length),
      review,
      upload: values.upload,
    });
  } finally {
    await handle.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runUploadCommand(process.argv.slice(2))
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
