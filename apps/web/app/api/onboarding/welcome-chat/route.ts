import { NextResponse } from 'next/server';
import { getSessionErrorResponse } from '@/app/api/chat/session-error-response';
import { APP_ROUTES } from '@/constants/routes';
import { getSessionContext, withDbSessionTx } from '@/lib/auth/session';
import { ensureOnboardingFirstAction } from '@/lib/db/onboarding-first-action';
import { captureError } from '@/lib/error-tracking';
import { getCurrentOnboardingSessionId } from '@/lib/onboarding/session';
import { ensureChatWorkRecord } from '@/lib/tasks/chat-work-record';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;
const MAX_INITIAL_REPLY_LENGTH = 2000;

function buildWelcomeChatRoute(conversationId: string): string {
  return `${APP_ROUTES.CHAT}/${conversationId}?panel=profile&from=onboarding`;
}

export async function POST(request: Request) {
  try {
    const { user, profile } = await getSessionContext({
      requireProfile: false,
    });

    if (!profile) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    let initialReply = '';
    try {
      const body = (await request.json()) as { initialReply?: unknown };
      initialReply =
        typeof body.initialReply === 'string' ? body.initialReply.trim() : '';
    } catch {
      initialReply = '';
    }

    if (initialReply.length > MAX_INITIAL_REPLY_LENGTH) {
      return NextResponse.json(
        {
          error: `Initial reply must be ${MAX_INITIAL_REPLY_LENGTH} characters or less.`,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const onboardingSessionId = await getCurrentOnboardingSessionId().catch(
      () => null
    );

    const result = await withDbSessionTx(
      tx =>
        ensureOnboardingFirstAction(tx, {
          userId: user.id,
          profileId: profile.id,
          displayName: profile.displayName ?? profile.username ?? '',
          onboardingSessionId,
          initialReply,
        }),
      { clerkUserId: user.clerkId ?? undefined }
    );

    // JOV-4514: durable work record for the conversation. Covers the
    // newly-created, reused, and orphan-claimed paths above; idempotent.
    // Non-fatal: the welcome chat must still work if it fails.
    try {
      await ensureChatWorkRecord({
        conversationId: result.conversationId,
        creatorProfileId: profile.id,
      });
    } catch (workRecordError) {
      await captureError('Failed to create chat work record', workRecordError, {
        route: '/api/onboarding/welcome-chat',
        conversationId: result.conversationId,
      });
    }

    return NextResponse.json(
      {
        success: true,
        conversationId: result.conversationId,
        route: buildWelcomeChatRoute(result.conversationId),
        reused: result.reused,
        // Preserve the response contract without seeding speculative work.
        presenceBuildRunId: null,
      },
      {
        status: result.reused ? 200 : 201,
        headers: NO_STORE_HEADERS,
      }
    );
  } catch (error) {
    const sessionErrorResponse = getSessionErrorResponse(
      error,
      NO_STORE_HEADERS
    );
    if (sessionErrorResponse) {
      return sessionErrorResponse;
    }

    await captureError('Onboarding welcome chat bootstrap failed', error, {
      route: '/api/onboarding/welcome-chat',
    });

    return NextResponse.json(
      {
        success: false,
        error: 'Internal server error',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
