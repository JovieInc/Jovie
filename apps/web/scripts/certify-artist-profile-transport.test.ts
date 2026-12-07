import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { certifyArtistProfile } from './certify-artist-profile';

const directories: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(
    directories
      .splice(0)
      .map(path => rm(path, { recursive: true, force: true }))
  );
});

async function output() {
  const path = await mkdtemp(join(tmpdir(), 'initial-profile-transport-'));
  directories.push(path);
  return path;
}

const profileUrl = TIM_WHITE_PROFILE.publicProfileUrl;
function profileHtml() {
  const graph = [
    {
      '@id': `${profileUrl}#musicgroup`,
      name: TIM_WHITE_PROFILE.name,
      sameAs: [TIM_WHITE_PROFILE.spotifyUrl],
    },
  ];
  return `<link rel="canonical" href="${profileUrl}"><script type="application/ld+json">${JSON.stringify({ '@graph': graph })}</script><section data-testid="profile-aeo-content"></section>`;
}

async function collect(fetcher: typeof fetch, dir?: string) {
  const result = await certifyArtistProfile(
    ['--output', dir ?? (await output())],
    fetcher
  );
  return {
    ...result,
    report: JSON.parse(await readFile(result.reportPath, 'utf8')),
  };
}

describe('initial canonical profile transport', () => {
  it('retries one thrown initial profile request with a fresh no-store probe', async () => {
    const dir = await output();
    const revision = 'a'.repeat(40);
    const fetcher = vi.fn<typeof fetch>(async url => {
      if (String(url).endsWith('/api/health/build-info'))
        return Response.json({ commitSha: revision });
      expect(String(url)).toBe(profileUrl);
      return new Response(profileHtml());
    });
    fetcher.mockRejectedValueOnce(new TypeError('fetch failed'));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const pending = collect(fetcher, dir).catch(error => ({ error }));
    await vi.advanceTimersByTimeAsync(1_000);
    const evidence = await pending;

    expect(evidence).toMatchObject({
      report: { response: { status: 200 }, snapshot: { releaseSha: revision } },
    });
    const initialRequests = fetcher.mock.calls.filter(
      ([url]) => String(url) === profileUrl
    );
    expect(initialRequests).toHaveLength(2);
    for (const [, request] of initialRequests) {
      expect(request).toMatchObject({ cache: 'no-store', redirect: 'manual' });
      expect(request?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(initialRequests[1]?.[1]?.signal).not.toBe(
      initialRequests[0]?.[1]?.signal
    );
  });

  it('leaves evidence absent after exactly two initial transport failures', async () => {
    const dir = await output();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed'));
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const result = expect(collect(fetcher, dir)).rejects.toThrow(
      'fetch failed'
    );
    await vi.advanceTimersByTimeAsync(1_000);
    await result;

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await readdir(dir)).toEqual([]);
  });

  it('records an initial HTTP error without retrying it', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('', { status: 500 })
    );
    const result = await collect(fetcher);

    expect(result.failed).toBe(true);
    expect(result.report.response.status).toBe(500);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
