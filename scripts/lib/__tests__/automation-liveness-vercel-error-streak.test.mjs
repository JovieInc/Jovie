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
