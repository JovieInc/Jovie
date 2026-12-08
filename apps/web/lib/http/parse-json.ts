import { NextResponse } from 'next/server';
import { captureError } from '@/lib/error-tracking';
import { logger } from '@/lib/utils/logger';

interface ParseJsonOptions<T> {
  route: string;
  headers?: HeadersInit;
  logContext?: Record<string, unknown>;
  allowEmptyBody?: boolean;
  emptyBodyValue?: T;
  /**
   * Maximum allowed body size in bytes.
   * Default: 1MB (1048576 bytes)
   * Helps prevent DoS attacks via large payloads.
   */
  maxBodySize?: number;
  /** Capability-bearing requests must not log parser excerpts of the body. */
  redactParseErrors?: boolean;
}

/** Default max body size: 1MB */
const DEFAULT_MAX_BODY_SIZE = 1024 * 1024; // 1MB

/**
 * HTML form encodings that can never carry a JSON document. Clients that send
 * these (e.g. `curl -d url=...`) are misusing the API; reject them up front
 * with 415 instead of letting JSON.parse fail and reporting a server error.
 * Other types (notably `text/plain`, used by `navigator.sendBeacon`) are still
 * parsed as JSON.
 */
const FORM_CONTENT_TYPES = [
  'application/x-www-form-urlencoded',
  'multipart/form-data',
] as const;

function isFormContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (FORM_CONTENT_TYPES as readonly string[]).includes(mediaType);
}

type ParsedJsonSuccess<T> = {
  ok: true;
  data: T;
};

type ParsedJsonFailure = {
  ok: false;
  response: NextResponse;
};

export type ParsedJsonResult<T> = ParsedJsonSuccess<T> | ParsedJsonFailure;

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown JSON parse error';
  }
}

/**
 * Read request body with streaming size limit to prevent OOM attacks.
 * Stops reading if body exceeds maxSize bytes.
 */
async function readBodyWithLimit(
  request: Request,
  maxSize: number
): Promise<{ body: string; exceeded: boolean; actualSize: number }> {
  const reader = request.body?.getReader();
  if (!reader) {
    return { body: '', exceeded: false, actualSize: 0 };
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;

      // Stop reading if we exceed the limit
      if (totalBytes > maxSize) {
        reader.cancel();
        return { body: '', exceeded: true, actualSize: totalBytes };
      }

      chunks.push(value);
    }

    // Concatenate chunks and decode
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const decoder = new TextDecoder('utf-8');
    return {
      body: decoder.decode(combined),
      exceeded: false,
      actualSize: totalBytes,
    };
  } finally {
    reader.releaseLock();
  }
}

export async function parseJsonBody<T = unknown>(
  request: Request,
  options: ParseJsonOptions<T>
): Promise<ParsedJsonResult<T>> {
  const maxBodySize = options.maxBodySize ?? DEFAULT_MAX_BODY_SIZE;

  // Check Content-Length header first for early rejection
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number.parseInt(contentLength, 10) > maxBodySize) {
    logger.warn(`[${options.route}] Request body too large`, {
      contentLength,
      maxBodySize,
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Request body too large' },
        { status: 413, headers: options.headers }
      ),
    };
  }

  // Form-encoded bodies are a client error, not a server fault: reject with
  // 415 and a warning (no body excerpt) rather than a captured parse failure.
  const requestContentType = request.headers.get('content-type');
  if (isFormContentType(requestContentType)) {
    logger.warn(`[${options.route}] Unsupported request content type`, {
      route: options.route,
      requestUrl: request.url,
      contentType: requestContentType,
      ...options.logContext,
    });
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Unsupported Media Type',
          details: 'Send the request body as application/json',
        },
        { status: 415, headers: options.headers }
      ),
    };
  }

  // Use streaming read with size cap to prevent OOM if Content-Length is missing/spoofed
  const {
    body: rawBody,
    exceeded,
    actualSize,
  } = await readBodyWithLimit(request, maxBodySize);

  // Check if body exceeded limit during streaming read
  if (exceeded) {
    logger.warn(`[${options.route}] Request body exceeds size limit`, {
      actualSize,
      maxBodySize,
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Request body too large' },
        { status: 413, headers: options.headers }
      ),
    };
  }

  if (rawBody.trim().length === 0 && options.allowEmptyBody) {
    return {
      ok: true,
      data: options.emptyBodyValue ?? ({} as T),
    };
  }

  try {
    const parsed = JSON.parse(rawBody) as T;
    return { ok: true, data: parsed };
  } catch (error) {
    const safeError = options.redactParseErrors
      ? new Error('Invalid JSON')
      : error;
    const message = formatErrorMessage(safeError);
    const contentType = request.headers.get('content-type') ?? undefined;
    const context = {
      route: options.route,
      requestUrl: request.url,
      contentType,
      ...options.logContext,
    };

    await captureError(`[${options.route}] JSON parse failed`, safeError, {
      context: 'json_parse_failure',
      ...context,
    });

    const includeDetails = process.env.NODE_ENV === 'development';

    const response = NextResponse.json(
      {
        error: 'Invalid JSON in request body',
        details: includeDetails ? message : undefined,
      },
      {
        status: 400,
        headers: options.headers,
      }
    );

    return { ok: false, response };
  }
}
