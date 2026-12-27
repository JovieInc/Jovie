import { NextResponse } from 'next/server';
import { ovieFounderAccess } from '@/lib/api/ovie-founder-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { PrivateStorageUnavailable } from '@/lib/blob/private-upload';
import {
  DESIGN_CANDIDATE_MAX_BODY_BYTES,
  designCandidateStatusQuerySchema,
  designCandidateSubmissionSchema,
} from '@/lib/ovie/design-candidates';
import {
  DesignCandidateError,
  fileDesignCandidate,
  readDesignCandidateStatus,
} from '@/lib/ovie/design-candidates.server';

export const runtime = 'nodejs';

const ROUTE = '/api/ovie/design-candidates';

/**
 * Design loop stage 3 (JOV-16727): the Pen driver submits a candidate that
 * passed critique, and it becomes one Ovie card with its frame first.
 */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: ovieFounderAccess(),
    body: {
      schema: designCandidateSubmissionSchema,
      maxBodySize: DESIGN_CANDIDATE_MAX_BODY_BYTES,
    },
  },
  async ({ request, body }) => {
    try {
      const filed = await fileDesignCandidate(
        body,
        new URL(request.url).origin
      );
      return NextResponse.json(filed, {
        status: filed.outcome === 'created' ? 201 : 200,
      });
    } catch (error) {
      if (error instanceof PrivateStorageUnavailable)
        return NextResponse.json({ error: error.message }, { status: 503 });
      if (error instanceof DesignCandidateError) {
        return NextResponse.json(
          { error: error.code },
          { status: error.status }
        );
      }
      throw error;
    }
  }
);

/** Tim's answer on one candidate; `locked` is what the driver records. */
export const GET = defineRoute(
  { route: ROUTE, access: ovieFounderAccess() },
  async ({ request }) => {
    const params = new URL(request.url).searchParams;
    const query = designCandidateStatusQuerySchema.safeParse({
      requestId: params.get('requestId'),
      candidate: params.get('candidate'),
    });
    if (!query.success) {
      return NextResponse.json({ error: 'invalid_query' }, { status: 400 });
    }
    const status = await readDesignCandidateStatus(
      query.data.requestId,
      query.data.candidate
    );
    return status
      ? NextResponse.json(status)
      : NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
);
