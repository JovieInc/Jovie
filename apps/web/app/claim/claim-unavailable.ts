import { NextResponse } from 'next/server';
import { APP_ROUTES } from '@/constants/routes';

// Keep the original denial status and Retry-After. Never echo a claim token
// or query string into markup, logging, referrers or an external retry URL.
export function claimUnavailable(
  request: Request,
  message: string,
  init: ResponseInit
) {
  if (!request.headers.get('accept')?.includes('text/html'))
    return new NextResponse(message, init);
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  );
  const reason =
    init.status === 429
      ? 'Please wait a moment before trying again.'
      : 'Please try again in a few minutes.';
  return new NextResponse(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Claim unavailable | Jovie</title><main><h1>We couldn’t open your claim</h1><p>${reason}</p><a href="">Try Again</a> <a href="${APP_ROUTES.SUPPORT}">Contact Support</a></main></html>`,
    { ...init, headers }
  );
}
