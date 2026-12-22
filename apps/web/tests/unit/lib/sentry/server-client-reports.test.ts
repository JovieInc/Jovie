import { describe, expect, it } from 'vitest';
import { getBaseServerConfig } from '@/lib/sentry/config';

describe('server and edge Sentry client reports', () => {
  it('stay off so each request flush does not send its own envelope', () => {
    // Next.js wrappers flush after every request; with client reports on,
    // each flush sent a client_report envelope (one billed Vercel
    // Observability event per request).
    expect(getBaseServerConfig().sendClientReports).toBe(false);
  });
});
