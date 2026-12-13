import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { logger } from '@/lib/utils/logger';

type ExtensionMethod = 'GET' | 'POST';
const chromeExtensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/;

export function createExtensionCorsHeaders(
  request: Request,
  method: ExtensionMethod
): HeadersInit {
  const origin = request.headers.get('origin');
  const headers = { ...NO_STORE_HEADERS, Vary: 'Origin' };

  if (!origin || !chromeExtensionOrigin.test(origin)) {
    return headers;
  }

  return {
    ...headers,
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': `${method}, OPTIONS`,
  };
}

export function extensionPreflight(request: Request, method: ExtensionMethod) {
  return new NextResponse(null, {
    status: 204,
    headers: createExtensionCorsHeaders(request, method),
  });
}

export function isMissingExtensionSession(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message === 'Unauthorized' || error.message === 'User not found')
  );
}

export async function withExtensionResponse(
  request: Request,
  method: ExtensionMethod,
  failureMessage: string,
  handle: (response: {
    headers: HeadersInit;
    json: (data: unknown) => NextResponse;
    error: (status: number, message: string) => NextResponse;
  }) => Promise<Response>
): Promise<Response> {
  const headers = createExtensionCorsHeaders(request, method);
  const error = (status: number, message: string) =>
    NextResponse.json({ error: message }, { status, headers });
  try {
    return await handle({
      headers,
      json: data => NextResponse.json(data, { headers }),
      error,
    });
  } catch (cause) {
    if (isMissingExtensionSession(cause)) {
      return error(401, 'Unauthorized');
    }
    logger.error(failureMessage);
    return error(500, failureMessage);
  }
}
