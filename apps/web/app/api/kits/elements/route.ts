/**
 * Kit reference import (JOV-17677). The browser uploads the image through
 * the existing file upload token; this route re-verifies the blob (owner
 * prefix, size, magic bytes), hashes the exact bytes, auto-tags its purpose
 * and locks it as v1 of a new kit element pinned in the kit.
 */

import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { serverFetch } from '@/lib/http/server-fetch';
import { writeKitManifest } from '@/lib/kits/kit-blob.server';
import { importKitElement } from '@/lib/kits/kit-elements.server';
import { kitRefusal, kitRouteAccess } from '@/lib/kits/kit-route-access';
import {
  FileBlobVerificationError,
  verifyFileBlob,
} from '@/lib/media/file-blob-verifier';
import { FILE_UPLOAD_POLICIES } from '@/lib/media/file-policy';

export const runtime = 'nodejs';

const bodySchema = z
  .object({
    kitId: z.uuid(),
    name: z.string().trim().min(1).max(120),
    caption: z.string().trim().max(500).optional(),
    fileName: z.string().trim().min(1).max(255),
    fileMimeType: z.string().max(255),
    blobPathname: z.string().min(1).max(1024),
  })
  .strict();

export const POST = defineRoute(
  {
    route: '/api/kits/elements',
    access: kitRouteAccess(),
    errorMessage: 'Reference was not added',
    body: {
      schema: bodySchema,
      invalidBody: () => ({ error: 'Reference details are incomplete' }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    try {
      const blob = await verifyFileBlob({
        blobPathname: body.blobPathname,
        userId: auth.blobOwnerId,
        surface: 'chat',
        fileName: body.fileName,
        fileMimeType: body.fileMimeType,
        maxSizeBytes: FILE_UPLOAD_POLICIES.chat.maxFileSizeBytes,
      });
      if (!blob.canonicalMimeType.startsWith('image/')) {
        return NextResponse.json(
          { error: 'Kit references are images' },
          { status: 400, headers: responseHeaders }
        );
      }
      const response = await serverFetch(blob.url, {
        timeoutMs: 10_000,
        context: 'Kit reference import',
      });
      if (!response.ok)
        throw new Error(`Reference image unavailable (${response.status})`);
      const sha256 = createHash('sha256')
        .update(Buffer.from(await response.arrayBuffer()))
        .digest('hex');
      const result = await importKitElement(
        {
          profileId: auth.profileId,
          actorUserId: auth.userId,
          kitId: body.kitId,
          name: body.name,
          fileName: body.fileName,
          caption: body.caption ?? null,
          ref: { url: blob.url, view: 'front', sha256 },
          source: 'imported',
        },
        writeKitManifest
      );
      return NextResponse.json(result, {
        status: 201,
        headers: responseHeaders,
      });
    } catch (error) {
      if (error instanceof FileBlobVerificationError) {
        return NextResponse.json(
          { error: 'That image could not be verified', code: error.code },
          { status: 400, headers: responseHeaders }
        );
      }
      return kitRefusal(error, responseHeaders);
    }
  }
);
