import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ovieFounderAccess } from '@/lib/api/ovie-founder-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  DESIGN_CANDIDATE_IMAGE_NAME,
  designCandidateStatusQuerySchema,
} from '@/lib/ovie/design-candidates';
import { readDesignCandidateImage } from '@/lib/ovie/design-candidates.server';

export const runtime = 'nodejs';

const paramsSchema = designCandidateStatusQuerySchema.extend({
  image: z.string().regex(DESIGN_CANDIDATE_IMAGE_NAME),
});

type Context = {
  readonly params: Promise<{
    requestId: string;
    candidate: string;
    image: string;
  }>;
};

/** A candidate's private frame or render, for the founder's Ovie card. */
export const GET = defineRoute(
  {
    route: '/api/ovie/design-candidates/[requestId]/[candidate]/[image]',
    access: ovieFounderAccess(),
  },
  async (_input: unknown, context: Context) => {
    const params = paramsSchema.safeParse(await context.params);
    if (!params.success) {
      return NextResponse.json({ error: 'invalid_image' }, { status: 400 });
    }
    const { requestId, candidate, image } = params.data;
    const blob = await readDesignCandidateImage(requestId, candidate, image);
    if (!blob?.stream) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    return new Response(blob.stream, {
      headers: {
        // Content-addressed and private: the browser may keep it, no CDN.
        'Cache-Control': 'private, max-age=86400, immutable',
        'Content-Disposition': 'inline',
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
);
