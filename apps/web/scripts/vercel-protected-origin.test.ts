import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { BYPASS_HEADER, bootstrapOriginBoundAccess } =
  require('./vercel-protected-origin.cjs') as {
    BYPASS_HEADER: string;
    bootstrapOriginBoundAccess: (
      url: string,
      options: {
        fetchImpl: ReturnType<typeof vi.fn>;
        bypassSecret: string;
        expectedCommitSha: string;
        expectedDeploymentOrigin: string;
        expectedEnvironment: 'production';
      }
    ) => Promise<unknown>;
  };

const DEPLOYMENT_URL = 'https://jovie-5sy8pmjja-jovie.vercel.app/';
const BUILD_INFO_URL = `${DEPLOYMENT_URL}api/health/build-info`;
const EXPECTED_SHA = '5b38bfd2d32ad88d80989cbf2c2bbbbc3140600e';

function responseFixture({
  status,
  location,
  contentType,
  setCookies = [],
  body = '',
}: {
  status: number;
  location?: string;
  contentType?: string;
  setCookies?: string[];
  body?: string;
}) {
  const headers = new Headers();
  if (location) headers.set('location', location);
  if (contentType) headers.set('content-type', contentType);
  for (const cookie of setCookies) headers.append('set-cookie', cookie);
  return {
    status,
    url: BUILD_INFO_URL,
    headers,
    text: vi.fn().mockResolvedValue(body),
  };
}

describe('exact-deployment bootstrap recovery', () => {
  it('retries a bootstrap 503 and verifies the same exact production build', async () => {
    const unavailable = responseFixture({ status: 503 });
    const setCookies = [
      '__vercel_live_token=opaque-cookie; Path=/; Secure; HttpOnly',
    ];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(
        responseFixture({ status: 307, location: BUILD_INFO_URL, setCookies })
      )
      .mockResolvedValueOnce(
        responseFixture({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            buildId: 'production-build',
            commitSha: EXPECTED_SHA,
            environment: 'production',
          }),
        })
      );

    vi.useFakeTimers();
    try {
      const verification = bootstrapOriginBoundAccess(DEPLOYMENT_URL, {
        fetchImpl,
        bypassSecret: 'sentinel-secret',
        expectedCommitSha: EXPECTED_SHA,
        expectedDeploymentOrigin: DEPLOYMENT_URL,
        expectedEnvironment: 'production',
      });
      const success = expect(verification).resolves.toMatchObject({
        buildInfo: { commitSha: EXPECTED_SHA, environment: 'production' },
      });

      await vi.advanceTimersByTimeAsync(1_000);
      await success;
    } finally {
      vi.useRealTimers();
    }

    expect(unavailable.text).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[1]).toEqual(fetchImpl.mock.calls[0]);
    expect(fetchImpl.mock.calls[2]?.[1].headers).not.toHaveProperty(
      BYPASS_HEADER
    );
  });

  it('waits out a 429 on the identity read, as long as the server asks', async () => {
    const limited = responseFixture({ status: 429 });
    limited.headers.set('retry-after', '20');
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        responseFixture({
          status: 307,
          location: BUILD_INFO_URL,
          setCookies: [
            '__vercel_live_token=opaque-cookie; Path=/; Secure; HttpOnly',
          ],
        })
      )
      .mockResolvedValueOnce(limited)
      .mockResolvedValueOnce(
        responseFixture({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            buildId: 'production-build',
            commitSha: EXPECTED_SHA,
            environment: 'production',
          }),
        })
      );

    vi.useFakeTimers();
    try {
      const verification = bootstrapOriginBoundAccess(DEPLOYMENT_URL, {
        fetchImpl,
        bypassSecret: 'sentinel-secret',
        expectedCommitSha: EXPECTED_SHA,
        expectedDeploymentOrigin: DEPLOYMENT_URL,
        expectedEnvironment: 'production',
      });
      const success = expect(verification).resolves.toMatchObject({
        buildInfo: { commitSha: EXPECTED_SHA, environment: 'production' },
      });

      await vi.advanceTimersByTimeAsync(19_000);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1_000);
      await success;
    } finally {
      vi.useRealTimers();
    }

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls[2]).toEqual(fetchImpl.mock.calls[1]);
  });

  it.each([
    { status: 503, attempts: 3 },
    { status: 429, attempts: 3 },
    { status: 403, attempts: 1 },
  ])(
    'fails closed after $attempts bootstrap attempt(s) on HTTP $status',
    async ({ status, attempts }) => {
      vi.useFakeTimers();
      try {
        const fetchImpl = vi
          .fn()
          .mockResolvedValue(responseFixture({ status }));
        const verification = bootstrapOriginBoundAccess(DEPLOYMENT_URL, {
          fetchImpl,
          bypassSecret: 'sentinel-secret',
          expectedCommitSha: EXPECTED_SHA,
          expectedDeploymentOrigin: DEPLOYMENT_URL,
          expectedEnvironment: 'production',
        });
        const failure = expect(verification).rejects.toThrow(
          `Vercel bypass bootstrap returned HTTP ${status}.`
        );

        await vi.advanceTimersByTimeAsync(3_000);
        await failure;
        expect(fetchImpl).toHaveBeenCalledTimes(attempts);
      } finally {
        vi.useRealTimers();
      }
    }
  );
});
