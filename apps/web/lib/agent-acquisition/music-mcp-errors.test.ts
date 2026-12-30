// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/music/mcp/route';
import { BASE_URL } from '@/constants/app';

const mocks = vi.hoisted(() => ({
  spotifySearch: vi.fn(),
  musicbrainzLimit: vi.fn(),
}));
vi.mock('@/lib/spotify/client', () => ({
  spotifyClient: { searchArtists: mocks.spotifySearch },
}));
vi.mock('@/lib/rate-limit', () => ({
  musicBrainzLookupLimiter: mocks.musicbrainzLimit,
  publicArtistApiLimiter: { limit: async () => ({ success: true }) },
  getClientIP: () => '192.0.2.1',
}));
const url = `${BASE_URL}/api/music/mcp`;
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
const rpc = (params: unknown) => ({
  jsonrpc: '2.0',
  id: '1',
  method: 'tools/call',
  params,
});
async function call(name: string, args: unknown) {
  const response = await POST(request(rpc({ name, arguments: args })));
  return { response, body: await response.json() };
}

describe('music MCP request errors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('bounds the streamed body and redacts malformed input', async () => {
    const oversized = await POST(
      request(
        rpc({
          name: 'search',
          arguments: { query: 'x'.repeat(17000) },
        })
      )
    );
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toEqual({
      error: 'Request body too large',
      code: 'INVALID_BODY',
      retryable: false,
      message: expect.stringMatching(/16384/),
    });
    const malformed = await POST(
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"private-token":',
      })
    );
    expect(malformed.status).toBe(400);
    expect((await malformed.clone().json()).message).toMatch(/JSON/);
    expect(await malformed.text()).not.toContain('private-token');
    expect(mocks.spotifySearch).not.toHaveBeenCalled();
  });
  it.each([
    { input: 'Tim White', kind: 'creator' },
    { input: '' },
    { input: 'Tim White', territory: 'USA' },
    { input: 'Tim White', token: 'private' },
    { input: 'http://open.spotify.com/artist/4Uwpa6zW3zzCSQvooQNksm' },
    {
      input: [
        'https://fixture-user',
        ':fixture-password@open.spotify.com/artist/4Uwpa6zW3zzCSQvooQNksm',
      ].join(''),
    },
    { input: 'isrc:GB-ARL-93-0013X', kind: 'track' },
  ])(
    'rejects invalid music resolution arguments before any external read: %j',
    async args => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const { body } = await call('resolve', args);
      expect(body.result.structuredContent).toEqual({
        error: {
          message: expect.stringMatching(/\S/),
          code: 'INVALID_INPUT',
          fields: expect.arrayContaining([
            expect.objectContaining({ path: expect.any(String) }),
          ]),
          retryable: false,
        },
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mocks.musicbrainzLimit).not.toHaveBeenCalled();
    }
  );

  it.each([
    [
      'resolve',
      { kind: 'artist', input: 'artist', territory: 'US', artist: 'private' },
      ['artist', 'territory'],
    ],
    [
      'resolve',
      { kind: 'track', input: 42, territory: 'private' },
      ['input', 'territory'],
    ],
    ['search', { query: 'spotify:private' }, ['query']],
    ['fetch', { id: 'private' }, ['id']],
  ] as const)(
    'names invalid %s fields without values',
    async (name, args, paths) => {
      const { body } = await call(name, args);
      const error = body.result.structuredContent.error;
      expect(error.fields.map((field: { path: string }) => field.path)).toEqual(
        paths
      );
      expect(JSON.stringify(body)).not.toContain('private');
    }
  );

  it('explains unsupported inputs', async () => {
    const { body } = await call('search', {
      query: 'https://example.com/private',
    });
    expect(body.result.structuredContent.error).toMatchObject({
      code: 'UNSUPPORTED_INPUT',
      message: expect.stringMatching(/\S/),
    });
  });
});
