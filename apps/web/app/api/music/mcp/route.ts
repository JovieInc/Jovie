import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { BASE_URL } from '@/constants/app';
import { createMusicMcpServer } from '@/lib/agent-acquisition/music-mcp';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { parseJsonBody } from '@/lib/http/parse-json';
import {
  createRateLimiter,
  createRateLimitHeaders,
  getClientIP,
  publicArtistApiLimiter,
  type RateLimiter,
} from '@/lib/rate-limit';
import {
  aiPlatformEgress,
  MUSIC_MCP_AI_EGRESS_CONFIG,
} from '@/lib/rate-limit/ai-egress';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const MUSIC_BODY_TIMEOUT_MS = 5_000;
let aiEgressLimiter: RateLimiter | undefined;

function originAllowed(request: Request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(BASE_URL).origin;
}

function bodyError(status: number, parseError?: string) {
  const code =
    status === 408
      ? 'BODY_TIMEOUT'
      : status === 499
        ? 'CANCELLED'
        : 'INVALID_BODY';
  const messages: Record<number, string> = {
    408: 'The request body timed out. Send the request again.',
    499: 'The request was cancelled. Start a new lookup to continue.',
    413: 'Reduce the JSON body to 16384 bytes or fewer.',
  };
  const failure = {
    code,
    retryable: status === 408,
    message:
      messages[status] ??
      'Send a valid JSON body with Content-Type application/json.',
  };
  // Parse errors have a public string error field. Keep it for existing clients.
  return Response.json(
    parseError ? { error: parseError, ...failure } : { error: failure },
    { status, headers: NO_STORE_HEADERS }
  );
}

/** Anonymous public reads. No write flag, write limiter or owner session. */
export async function POST(request: Request) {
  if (!originAllowed(request)) return new Response(null, { status: 403 });
  // AI platforms call from shared egress ranges, so they get one platform-wide
  // budget instead of a per-IP bucket that all of their users would share.
  const ip = getClientIP(request);
  const platform = aiPlatformEgress(ip);
  const limit = platform
    ? await (aiEgressLimiter ??= createRateLimiter(MUSIC_MCP_AI_EGRESS_CONFIG, {
        requireRedis: true,
      })).limit(platform)
    : await publicArtistApiLimiter.limit(ip);
  if (!limit.success)
    return Response.json(
      {
        error: {
          code: limit.unavailable ? 'RATE_LIMIT_UNAVAILABLE' : 'RATE_LIMITED',
          message: limit.unavailable
            ? 'The request limit could not be checked. Try again in 60 seconds.'
            : 'Too many requests. Try again in 60 seconds.',
          retryable: true,
        },
      },
      {
        status: limit.unavailable ? 503 : 429,
        headers: {
          ...NO_STORE_HEADERS,
          ...createRateLimitHeaders(limit),
          'Retry-After': '60',
        },
      }
    );
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), MUSIC_BODY_TIMEOUT_MS);
  const signal = AbortSignal.any([request.signal, deadline.signal]);
  let body;
  try {
    // Aborting the pipe cancels a stalled reader and its upstream request body.
    const boundedRequest = new Request(request, {
      body: request.body?.pipeThrough(new TransformStream(), { signal }),
      signal,
      duplex: 'half',
    } as RequestInit);
    body = await parseJsonBody(boundedRequest, {
      route: 'public-music-mcp',
      maxBodySize: 16384,
      redactParseErrors: true,
      headers: NO_STORE_HEADERS,
    });
  } catch {
    return bodyError(
      deadline.signal.aborted ? 408 : request.signal.aborted ? 499 : 400
    );
  } finally {
    clearTimeout(timer);
  }
  if (!body.ok) {
    const { error } = await body.response.json();
    return bodyError(body.response.status, error);
  }
  const server = createMusicMcpServer(request.signal);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, {
      parsedBody: body.data,
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } finally {
    await server.close();
  }
}

// Stateless JSON transport does not offer an SSE stream or session deletion.
export function GET(request: Request) {
  return new Response(null, {
    status: originAllowed(request) ? 405 : 403,
    headers: { ...NO_STORE_HEADERS, Allow: 'POST' },
  });
}
export const DELETE = GET;
