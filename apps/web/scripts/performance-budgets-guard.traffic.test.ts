import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import {
  parseGuardCliArgs,
  runPerformanceBudgetsGuard,
} from './performance-budgets-guard';

const { chromiumLaunch } = vi.hoisted(() => ({ chromiumLaunch: vi.fn() }));
vi.mock('@playwright/test', () => ({ chromium: { launch: chromiumLaunch } }));

it('writes observed browser traffic when measurement fails', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'performance-guard-traffic-'));
  const path = join(directory, 'traffic.ndjson');
  vi.stubEnv('RELEASE_BROWSER_TRAFFIC_RECEIPT_PATH', path);
  vi.stubEnv('RELEASE_BROWSER_TRAFFIC_SHA', 'release-sha');
  type RequestListener = (request: {
    url(): string;
    isNavigationRequest(): boolean;
  }) => void;
  const context = {
    on: vi.fn((event: string, listener: RequestListener) => {
      expect(event).toBe('request');
      listener({
        url: () => 'http://127.0.0.1:4100/api/px',
        isNavigationRequest: () => false,
      });
    }),
  };
  chromiumLaunch.mockResolvedValue({
    on: vi.fn((event: string, listener: (context: unknown) => void) => {
      expect(event).toBe('context');
      listener(context);
    }),
    close: vi.fn(),
  });

  try {
    await expect(
      runPerformanceBudgetsGuard(
        parseGuardCliArgs([
          '--base-url',
          'http://127.0.0.1:4100',
          '--auth-path',
          join(directory, 'missing-auth.json'),
          '--route-id',
          'creator-chat',
        ])
      )
    ).rejects.toThrow('requires auth');

    expect(context.on).toHaveBeenCalledOnce();
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({
      sha: 'release-sha',
      routeIds: ['creator-chat'],
      hosts: {
        '127.0.0.1': { requests: 1, meteredPaths: { '/api/px': 1 } },
      },
    });
  } finally {
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  }
});
