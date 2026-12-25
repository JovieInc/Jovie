import 'server-only';

import { NextResponse } from 'next/server';
import type { AccessPolicy } from '@/lib/api/route-pipeline';
import {
  getSessionContext,
  isUnauthorizedSessionError,
} from '@/lib/auth/session';
import { KitArtboardEditError } from './kit-artboard.server';
import { KitLibraryError, requireKitAccess } from './kit-library.server';

/** Kit routes (JOV-17677): the signed-in creator with exact access to their active profile. */
export interface KitRouteAuth {
  readonly profileId: string;
  readonly userId: string;
  /** Owner segment of `jovie/files/chat/<id>/` upload paths. */
  readonly blobOwnerId: string;
}

const UNAUTHORIZED = {
  ok: false,
  status: 401,
  body: { error: 'Unauthorized' },
} as const;

const NOT_FOUND = {
  ok: false,
  status: 404,
  body: { error: 'Not found' },
} as const;

export function kitRouteAccess(): AccessPolicy<KitRouteAuth> {
  return {
    name: 'creator-profile',
    async authorize() {
      try {
        const { profile, user, clerkUserId } = await getSessionContext({
          requireProfile: true,
        });
        if (!profile || !user) return UNAUTHORIZED;
        await requireKitAccess({ userId: user.id, profileId: profile.id });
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
        if (error instanceof KitLibraryError) return NOT_FOUND;
        throw error;
      }
    },
  };
}

const LIBRARY_STATUS: Record<KitLibraryError['code'], number> = {
  kit_not_found: 404,
  element_not_found: 404,
  shot_not_found: 404,
  kept_shot_not_found: 404,
  element_version_invalid: 409,
  element_unlocked: 409,
};

const EDIT_MESSAGES: Partial<Record<KitArtboardEditError['reason'], string>> = {
  'stale-revision': 'The artboard changed. Reload to see the latest.',
  'stale-base': 'That shot changed since the region was marked.',
  'region-changed-outside':
    'The result changed pixels outside the marked region.',
  'keep-needs-shot': 'This frame has no shot to keep yet.',
};

/** Known refusals become 4xx; anything else rethrows to the pipeline's 500. */
export function kitRefusal(
  error: unknown,
  headers: Readonly<Record<string, string>>
) {
  if (error instanceof KitLibraryError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: LIBRARY_STATUS[error.code], headers }
    );
  }
  if (error instanceof KitArtboardEditError) {
    return NextResponse.json(
      {
        error: EDIT_MESSAGES[error.reason] ?? 'That edit is not allowed.',
        code: error.reason,
      },
      { status: error.reason === 'stale-revision' ? 409 : 400, headers }
    );
  }
  throw error;
}
