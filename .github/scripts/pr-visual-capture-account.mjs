import { ACCOUNT_CAPTURE_ROUTE } from './pr-visual-capture-surfaces.mjs';

const sessions = [
  {
    id: 'capture-account-session',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/141.0.0.0 Safari/537.36',
    createdAt: '2026-10-01T12:00:00Z',
    updatedAt: '2026-10-01T12:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
  },
];

// Synthetic creator auth opens the app shell but has no stored Better Auth
// sessions. Supply the read model only in this isolated visual capture.
export async function installAccountCapture(page, route, baseUrl) {
  if (route !== ACCOUNT_CAPTURE_ROUTE) return;
  const origin = new URL(baseUrl).origin;
  await page.route(
    url => url.origin === origin && url.pathname === '/api/auth/list-sessions',
    request =>
      request.request().method() === 'GET'
        ? request.fulfill({ json: sessions })
        : request.fallback()
  );
}
