import 'server-only';

import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  PHOTO_MAX_BODY_BYTES,
  PHOTO_MAX_EDGE,
  photoApprovalMeta,
} from './contract';

export class PhotoUploadError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

async function readPhotoForm(request: Request) {
  const contentType = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) {
    throw new PhotoUploadError('Expected multipart/form-data', 415);
  }
  if (Number(request.headers.get('content-length')) > PHOTO_MAX_BODY_BYTES) {
    throw new PhotoUploadError('Photo upload exceeds 20 MB', 413);
  }

  let exceeded = false;
  let bytes = 0;
  const body = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > PHOTO_MAX_BODY_BYTES) {
          exceeded = true;
          controller.error(new Error('Photo upload exceeds 20 MB'));
          return;
        }
        controller.enqueue(chunk);
      },
    })
  );
  try {
    return await new Response(body, {
      headers: { 'content-type': contentType },
    }).formData();
  } catch {
    throw exceeded
      ? new PhotoUploadError('Photo upload exceeds 20 MB', 413)
      : new PhotoUploadError('Invalid photo form');
  }
}

// Permit a TIFF EXIF directory containing just one inline orientation tag.
// Disallow linked directories and trailing data that could carry GPS or IDs.
function hasOnlyOrientation(exif: Buffer) {
  const tiff = exif.subarray(
    exif.subarray(0, 6).toString('ascii') === 'Exif\0\0' ? 6 : 0
  );
  if (tiff.length !== 26) return false;
  const byteOrder = tiff.subarray(0, 2).toString('ascii');
  if (byteOrder !== 'II' && byteOrder !== 'MM') return false;
  const read16 =
    byteOrder === 'II'
      ? tiff.readUInt16LE.bind(tiff)
      : tiff.readUInt16BE.bind(tiff);
  const read32 =
    byteOrder === 'II'
      ? tiff.readUInt32LE.bind(tiff)
      : tiff.readUInt32BE.bind(tiff);
  return (
    read16(2) === 42 &&
    read32(4) === 8 &&
    read16(8) === 1 &&
    read16(10) === 0x0112 &&
    read16(12) === 3 &&
    read32(14) === 1 &&
    read16(18) >= 1 &&
    read16(18) <= 8 &&
    read16(20) === 0 &&
    read32(22) === 0
  );
}

async function validateJpeg(
  bytes: Buffer,
  expectedHash: string,
  edited: boolean
) {
  if (createHash('sha256').update(bytes).digest('hex') !== expectedHash) {
    throw new PhotoUploadError('Photo checksum does not match');
  }
  try {
    const image = sharp(bytes, {
      limitInputPixels: PHOTO_MAX_EDGE ** 2,
      failOn: 'warning',
    });
    const info = await image.metadata();
    if (
      info.format !== 'jpeg' ||
      !info.width ||
      !info.height ||
      Math.max(info.width, info.height) > PHOTO_MAX_EDGE ||
      info.iptc ||
      info.xmp ||
      info.comments?.length ||
      (info.exif && (!edited || !hasOnlyOrientation(info.exif)))
    ) {
      throw new PhotoUploadError(
        'Expected a JPEG with stripped metadata and a long edge at most 4096 px'
      );
    }
    await image.resize(1, 1).toBuffer();
    return info;
  } catch (error) {
    if (error instanceof PhotoUploadError) throw error;
    throw new PhotoUploadError('Invalid JPEG');
  }
}

export async function parseApprovedPhotoUpload(request: Request) {
  const form = await readPhotoForm(request);
  const editedPart = form.get('edited');
  const originalPart = form.get('original');
  const metaPart = form.get('meta');
  if (
    !(editedPart instanceof File) ||
    !(originalPart instanceof File) ||
    metaPart === null ||
    [...form.keys()].length !== 3
  ) {
    throw new PhotoUploadError('Expected edited, original and meta parts');
  }

  let metadata: unknown;
  try {
    metadata = JSON.parse(
      typeof metaPart === 'string' ? metaPart : await metaPart.text()
    );
  } catch {
    throw new PhotoUploadError('Invalid photo metadata JSON');
  }
  const parsed = photoApprovalMeta.safeParse(metadata);
  if (!parsed.success) throw new PhotoUploadError('Invalid photo metadata');

  const meta = parsed.data;
  const original = Buffer.from(await originalPart.arrayBuffer());
  const edited = Buffer.from(await editedPart.arrayBuffer());
  await validateJpeg(original, meta.originalSha256, false);
  const info = await validateJpeg(edited, meta.editedSha256, true);
  if (
    (info.width !== meta.pixelWidth || info.height !== meta.pixelHeight) &&
    (info.autoOrient.width !== meta.pixelWidth ||
      info.autoOrient.height !== meta.pixelHeight)
  ) {
    throw new PhotoUploadError('Edited JPEG dimensions do not match metadata');
  }
  return { meta, photos: { original, edited } };
}
