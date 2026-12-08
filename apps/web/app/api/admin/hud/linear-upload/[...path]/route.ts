import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  type OperatorRouteInput,
  operatorAccess,
} from '@/lib/api/route-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { captureError } from '@/lib/error-tracking';
import { LINEAR_UPLOAD_PATH } from '@/lib/ovie/linear-inbox-body';
import { fetchLinearUploadAsset } from '@/lib/ovie/linear-upload-proxy.server';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const ParamsSchema = z.object({
  path: z.array(z.string().min(1).max(120)).min(1).max(8),
});

async function getHandler(
  _input: OperatorRouteInput,
  context: { params: Promise<{ path: string[] }> }
) {
  const parsed = ParamsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid Linear upload request' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const assetPath = parsed.data.path.join('/');
  if (!LINEAR_UPLOAD_PATH.test(assetPath)) {
    return NextResponse.json(
      { error: 'Linear upload path not allowed' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    return await fetchLinearUploadAsset(assetPath);
  } catch (error) {
    await captureError('Failed to proxy Linear upload', error, {
      route: '/api/admin/hud/linear-upload/[...path]',
      assetPath,
    });
    return NextResponse.json(
      { error: 'Linear upload unavailable' },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}

export const GET = defineRoute(
  {
    route: '/api/admin/hud/linear-upload/[...path]',
    access: operatorAccess({ purpose: 'read' }),
    legacy: { cache: 'pipeline-responses-only', unhandledErrors: 'rethrow' },
  },
  getHandler
);
