/**
 * Work version stacks (JOV-9226).
 *
 * GET lists a work's versions, newest first; a work with no stack shows its
 * legacy release/recording URL columns as an implicit v1.
 *
 * POST appends a version from an audio blob the browser already uploaded
 * through `/api/library/audio/upload-token`. The blob is re-verified on the
 * server (ownership prefix, size, magic bytes), and the stored URL, size and
 * MIME come from that verification, never from the request body.
 */

import { NextResponse } from 'next/server';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import {
  AudioBlobVerificationError,
  verifyAudioBlob,
} from '@/lib/audio/blob-verifier';
import { AUDIO_MAX_FILE_SIZE_BYTES } from '@/lib/audio/constants';
import {
  getSessionContext,
  isUnauthorizedSessionError,
} from '@/lib/auth/session';
import { WorkVersionError } from '@/lib/library/version-stacks';
import {
  createAssetVersion,
  listWorkVersions,
  requireWorkVersionAccess,
} from '@/lib/library/version-stacks.server';
import {
  createVersionFromBlobSchema,
  workRefSchema,
} from '@/lib/library/version-stacks-contract';

export const runtime = 'nodejs';

const ROUTE = '/api/library/versions';

interface WorkVersionAuth {
  readonly profileId: string;
  readonly userId: string;
  /** Owner segment of `jovie/audio/library/<id>/` upload paths. */
  readonly blobOwnerId: string;
}

const UNAUTHORIZED = {
  ok: false,
  status: 401,
  body: { error: 'Unauthorized' },
} as const;

/** The signed-in creator, with exact access to their active profile. */
function workVersionAccess(): AccessPolicy<WorkVersionAuth> {
  return {
    name: 'creator-profile',
    async authorize() {
      try {
        const { profile, user, clerkUserId } = await getSessionContext({
          requireProfile: true,
        });
        if (!profile || !user) return UNAUTHORIZED;
        await requireWorkVersionAccess({
          userId: user.id,
          profileId: profile.id,
        });
        return {
          ok: true,
          auth: {
            profileId: profile.id,
            userId: user.id,
            blobOwnerId: clerkUserId,
          },
        };
      } catch (error) {
        if (isUnauthorizedSessionError(error)) return UNAUTHORIZED;
        throw error;
      }
    },
  };
}

const VERSION_ERROR_STATUS: Record<WorkVersionError['code'], number> = {
  work_not_found: 404,
  version_not_found: 404,
  release_not_found: 404,
  parent_invalid: 400,
  master_ineligible: 400,
  release_mismatch: 400,
  stack_full: 409,
  storage_key_in_use: 409,
  confirm_required: 409,
};

/** Known refusals become 4xx; anything else goes to the pipeline's 500. */
function refusal(error: unknown, headers: Readonly<Record<string, string>>) {
  if (error instanceof WorkVersionError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: VERSION_ERROR_STATUS[error.code], headers }
    );
  }
  if (error instanceof AudioBlobVerificationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        rule: error.rule,
        cta: error.cta,
      },
      { status: 400, headers }
    );
  }
  throw error;
}

export const GET = defineRoute(
  {
    route: ROUTE,
    access: workVersionAccess(),
    errorMessage: 'Unable to load versions',
  },
  async ({ request, auth, responseHeaders }) => {
    const params = new URL(request.url).searchParams;
    const work = workRefSchema.safeParse({
      workType: params.get('workType'),
      workId: params.get('workId'),
    });
    if (!work.success) {
      return NextResponse.json(
        { error: 'Choose a release or recording' },
        { status: 400, headers: responseHeaders }
      );
    }
    try {
      const stack = await listWorkVersions(auth.profileId, work.data);
      return NextResponse.json(stack, { headers: responseHeaders });
    } catch (error) {
      return refusal(error, responseHeaders);
    }
  }
);

export const POST = defineRoute(
  {
    route: ROUTE,
    access: workVersionAccess(),
    errorMessage: 'Version was not saved',
    body: {
      schema: createVersionFromBlobSchema,
      invalidBody: error => ({
        error: 'Version details are incomplete',
        details: error.issues.map(issue => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    try {
      const blob = await verifyAudioBlob({
        blobUrl: body.blobUrl,
        blobPathname: body.blobPathname,
        userId: auth.blobOwnerId,
        surface: 'library',
        fileName: body.fileName,
        fileMimeType: body.fileMimeType,
        maxSizeBytes: AUDIO_MAX_FILE_SIZE_BYTES,
      });
      const result = await createAssetVersion({
        profileId: auth.profileId,
        actorUserId: auth.userId,
        work: { workType: body.workType, workId: body.workId },
        role: body.role,
        stemLabel: body.stemLabel,
        parentVersionId: body.parentVersionId,
        origin: body.origin,
        checksumSha256: body.checksumSha256,
        durationMs: body.durationMs,
        loudnessLufs: body.loudnessLufs,
        consentEvidence: body.consentEvidence,
        licenseEvidence: body.licenseEvidence,
        storageKey: blob.pathname,
        storageUrl: blob.url,
        fileName: body.fileName,
        mimeType: blob.canonicalMimeType,
        sizeBytes: blob.sizeBytes,
      });
      return NextResponse.json(result, {
        status: result.created ? 201 : 200,
        headers: responseHeaders,
      });
    } catch (error) {
      return refusal(error, responseHeaders);
    }
  }
);
