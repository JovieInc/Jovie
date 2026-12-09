import 'server-only';

import { env } from '@/lib/env-server';
import { LINEAR_UPLOAD_PATH } from '@/lib/ovie/linear-inbox-body';

/**
 * Fetch a Linear-hosted upload with the workspace API credential.
 * Caller must validate `path` with {@link LINEAR_UPLOAD_PATH}.
 */
export async function fetchLinearUploadAsset(path: string): Promise<Response> {
  const apiKey = env.LINEAR_API_KEY;
  if (!apiKey) {
    return new Response('Linear uploads are not configured', { status: 503 });
  }
  if (!LINEAR_UPLOAD_PATH.test(path)) {
    return new Response('Invalid Linear upload path', { status: 400 });
  }

  const upstream = await fetch(`https://uploads.linear.app/${path}`, {
    headers: {
      Authorization: apiKey,
      'User-Agent': 'Jovie-HUD/1.0',
    },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });

  if (!upstream.ok) {
    return new Response(null, { status: upstream.status === 401 ? 403 : 404 });
  }

  const bytes = await upstream.arrayBuffer();
  const contentType = upstream.headers.get('content-type') ?? 'image/png';

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=300, stale-while-revalidate=3600',
    },
  });
}
