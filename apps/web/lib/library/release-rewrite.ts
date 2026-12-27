import { type NextRequest, NextResponse } from 'next/server';
import { isReservedUsername } from '@/lib/validation/username-core';

export function rewriteReleaseAccess(req: NextRequest) {
  const url = req.nextUrl;
  if (!url.searchParams.has('key') || !['GET', 'HEAD'].includes(req.method))
    return null;
  if (
    !/^\/(?!app\/|api\/|p\/|a\/|r\/|drop\/|release-access\/)[\w.-]+\/[\w.-]+(?:\/[\w.-]+)?\/?$/.test(
      url.pathname
    )
  )
    return null;
  if (isReservedUsername(url.pathname.split('/')[1])) return null;
  const destination = url.clone();
  destination.pathname = '/p/release-access';
  destination.search = '';
  const headers = new Headers(req.headers);
  headers.set('x-release-path', url.pathname.replace(/\/$/, ''));
  const keys = url.searchParams.getAll('key');
  headers.set(
    'x-release-key',
    keys.length === 1 && /^[a-zA-Z0-9_-]{1,128}$/.test(keys[0]) ? keys[0] : '!'
  );
  const attribution = new URLSearchParams();
  for (const [name, value] of url.searchParams)
    if (name.startsWith('utm_') || name === 'dsp')
      attribution.append(name, value);
  headers.set('x-release-attribution', attribution.toString());
  const response = NextResponse.rewrite(destination, { request: { headers } });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  response.headers.set('Referrer-Policy', 'no-referrer');
  // A keyed preview needs only server-rendered markup and native audio.
  response.headers.set(
    'Content-Security-Policy',
    "script-src 'none'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'"
  );
  return response;
}
