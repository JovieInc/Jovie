import { describe, expect, it, vi } from 'vitest';

import {
  countMatchingErrorStreak,
  observeVercelProductionErrorStreak,
} from '../vercel-production-error-streak.mjs';

describe('vercel-production-error-streak', () => {
  it('alarms on three consecutive ERROR deployments with the same code', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        deployments: [
          { readyState: 'ERROR', errorCode: 'FUNCTION_PAYLOAD_TOO_LARGE' },
          { readyState: 'ERROR', errorCode: 'FUNCTION_PAYLOAD_TOO_LARGE' },
          { readyState: 'ERROR', errorCode: 'FUNCTION_PAYLOAD_TOO_LARGE' },
          { readyState: 'READY' },
        ],
      })
    );
    const result = await observeVercelProductionErrorStreak(
      { streak: 3 },
      { fetchImpl, vercelToken: 't', projectId: 'prj_1' }
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/production-error-streak-3/);
  });

  it('scopes the deployments list to the team the OIDC token was minted for', async () => {
    /** @type {string[]} */
    const urls = [];
    /** @param {RequestInfo | URL} input */
    const fetchImpl = async input => {
      urls.push(input instanceof Request ? input.url : String(input));
      return Response.json({ deployments: [] });
    };
    await observeVercelProductionErrorStreak(
      {},
      { fetchImpl, vercelToken: 't', projectId: 'prj_1', teamId: 'team_1' }
    );
    const url = new URL(urls[0] ?? 'https://invalid.example');
    expect(url.host).toBe('api.vercel.com');
    expect(url.pathname).toBe('/v6/deployments');
    expect(url.searchParams.get('teamId')).toBe('team_1');
    expect(url.searchParams.get('projectId')).toBe('prj_1');
  });

  it('fails closed when Vercel refuses the token instead of reporting no deployments', async () => {
    const fetchImpl = async () =>
      Response.json({ error: { code: 'forbidden' } }, { status: 403 });
    const result = await observeVercelProductionErrorStreak(
      {},
      { fetchImpl, vercelToken: 't', projectId: 'prj_1', teamId: 'team_1' }
    );
    expect(result).toMatchObject({
      ok: false,
      reason: 'vercel-deployments-http-403',
    });
  });

  it('counts streak until state changes or errorCode diverges', () => {
    const { streak, alarming } = countMatchingErrorStreak(
      [
        { readyState: 'ERROR', errorCode: 'A' },
        { readyState: 'ERROR', errorCode: 'A' },
        { readyState: 'ERROR', errorCode: 'B' },
      ],
      3
    );
    expect(streak).toBe(2);
    expect(alarming).toBe(false);
  });
});
