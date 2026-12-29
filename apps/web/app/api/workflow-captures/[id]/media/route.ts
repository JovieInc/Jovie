import { NextResponse } from 'next/server';
import { getBlobWithRetry } from '@/lib/blob/get-with-retry';
import { privateBlobOptions } from '@/lib/blob/private-store';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { resolveOviePrincipal } from '@/lib/ovie/mcp/principal';
import { WorkflowCaptureExecutionResultSchema } from '@/lib/workflow-capture/contract';
import { workflowCaptureErrorResponse } from '@/lib/workflow-capture/route-error';
import {
  loadOwnedWorkflowCapture,
  WorkflowCaptureError,
} from '@/lib/workflow-capture/server';

export const runtime = 'nodejs';

interface RouteParams {
  readonly params: Promise<{ readonly id: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const principal = await resolveOviePrincipal(request);
  if (!principal.authenticated || !principal.subject) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  const userId = principal.subject;
  const { id } = await params;
  try {
    const capture = await loadOwnedWorkflowCapture(id, userId);
    const stored = WorkflowCaptureExecutionResultSchema.safeParse(
      capture.executionResult
    );
    if (!stored.success || stored.data.state === 'revoked') {
      throw new WorkflowCaptureError('capture-media-unavailable', 404);
    }
    if (Date.parse(capture.payload.expiresAt) <= Date.now()) {
      throw new WorkflowCaptureError('capture-request-expired', 410);
    }
    const range = request.headers.get('range');
    const blob = await getBlobWithRetry(
      stored.data.pathname,
      {
        ...(await privateBlobOptions()),
        useCache: false,
        ...(range ? { headers: { Range: range } } : {}),
      },
      'workflow-capture.media'
    );
    if (!blob || blob.statusCode !== 200 || !blob.stream) {
      throw new WorkflowCaptureError('capture-media-unavailable', 404);
    }
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'Content-Disposition': 'inline',
      'Content-Type': blob.blob.contentType,
      ETag: blob.blob.etag,
    });
    for (const header of ['accept-ranges', 'content-length', 'content-range']) {
      const value = blob.headers.get(header);
      if (value) headers.set(header, value);
    }
    return new Response(blob.stream, {
      headers,
      status: headers.has('content-range') ? 206 : 200,
    });
  } catch (error_) {
    return workflowCaptureErrorResponse(
      error_,
      '/api/workflow-captures/[id]/media'
    );
  }
}
