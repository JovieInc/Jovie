// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { fetchCache, GET } from '@/app/(dynamic)/playlists/draft/[token]/route';
import {
  copyPlaylistDraft,
  createPlaylistDraft,
  switchOffPlaylistDraft,
} from '@/app/app/(shell)/admin/playlists/draft-actions';
import PlaylistDraftsPage from '@/app/app/(shell)/admin/playlists/page';
import { toRecordedAddress } from '@/lib/privacy/recorded-address';
import {
  createDraft,
  disableDraft,
  draftPath,
  listDrafts,
} from './drafts.server';

const pg = new PGlite();
const db = drizzle(pg);
const fetchMock = vi.fn<typeof fetch>();
const auth = vi.hoisted(() => ({ page: vi.fn(), action: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: auth.page,
}));
vi.mock('@/lib/admin/middleware', () => ({ requireAdmin: auth.action }));
vi.mock('@/lib/auth/cached', () => ({
  getFreshAuth: async () => ({ userId: 'artist' }),
}));
vi.mock('@/components/features/admin/layout/AdminPage', () => ({
  AdminPage: () => null,
}));
vi.mock('@/app/app/(shell)/admin/playlists/playlist-actions', () => ({
  approvePlaylist: vi.fn(),
  rejectPlaylist: vi.fn(),
}));
vi.mock('@/app/app/(shell)/admin/playlists/playlists-data', () => ({
  loadAdminPlaylists: vi.fn(),
}));
vi.mock('@/app/app/(shell)/admin/playlists/AdminPlaylistsContent', () => ({
  AdminPlaylistsContent: () => null,
}));
vi.mock('@/app/app/(shell)/admin/playlists/PlaylistDrafts', () => ({
  PlaylistDrafts: () => null,
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (
    fn: (tx: unknown) => Promise<unknown>,
    options: { system?: boolean }
  ) => {
    expect(options.system).toBe(true);
    return db.transaction(tx => fn(tx));
  },
}));
vi.mock('@/lib/utils/pii-encryption', () => {
  const vault = new Map<string, string>();
  return {
    encryptPII: (value: string, key: string[]) => {
      const ref = key.join(':');
      vault.set(ref, value);
      return ref;
    },
    decryptPII: (ref: string, key: string[]) =>
      ref === key.join(':') ? vault.get(ref) : null,
  };
});
const playlistId = 'ExamplePlaylist0000001';
const link = `https://open.spotify.com/playlist/${playlistId}`;
const data = {
  title: 'After the Last Ferry 🌊',
  curator: 'Indigo Vale',
  link: `${link}?si=ignored#ignore`,
};
const staff = 'staff';

async function make() {
  const row = await createDraft(staff, data);
  if (!row) throw new Error('Could not create fixture');
  const path = await draftPath(staff, row.id);
  if (!path) throw new Error('Missing path');
  return { ...row, token: path.split('/').at(-1) ?? '' };
}
function open(token: string, userAgent = 'Mozilla/5.0 (iPhone) Instagram 320') {
  return GET(
    new Request('https://example.test', {
      headers: { 'User-Agent': userAgent },
    }),
    { params: Promise.resolve({ token }) }
  );
}
async function notFound(token: string, ua?: string) {
  const response = await open(token, ua);
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  expect(await response.text()).toBe('Not found');
}
beforeAll(async () => {
  await pg.exec(
    `CREATE ROLE visitor; CREATE FUNCTION is_system_rls_session() RETURNS boolean LANGUAGE sql AS 'SELECT false';`
  );
  await pg.exec(
    readFileSync(
      join(__dirname, '../../drizzle/migrations/0211_playlist_drafts.sql'),
      'utf8'
    )
  );
  await pg.exec('GRANT ALL ON playlist_drafts TO visitor');
}, 30000);
beforeEach(async () => {
  await pg.exec('TRUNCATE playlist_drafts');
  vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await pg.close();
});

describe('private playlist draft', () => {
  it('revokes links independently and fails closed on expiry, unknown keys and preview crawlers', async () => {
    const a = await make();
    const b = await make();
    expect(a.token).toMatch(/^[\w-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(await listDrafts(staff)).toHaveLength(2);
    expect(
      (
        await pg.query(
          "SELECT expires_at-created_at=interval '60 days' AS valid FROM playlist_drafts"
        )
      ).rows
    ).toEqual([{ valid: true }, { valid: true }]);
    await disableDraft(staff, a.id);
    expect(await draftPath(staff, a.id)).toBeNull();
    expect(await listDrafts(staff)).toEqual([
      expect.objectContaining({ id: b.id }),
    ]);
    await notFound(a.token);
    await notFound('wrong');
    await notFound('x'.repeat(43));
    await notFound(b.token, 'facebookexternalhit/1.1');
    await notFound(b.token, 'Slackbot-LinkExpanding');
    await pg.query(
      `UPDATE playlist_drafts SET created_at=now()-interval '1440 hours', expires_at=now() WHERE id=$1`,
      [b.id]
    );
    await notFound(b.token);
    expect(await draftPath(staff, b.id)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('serves oEmbed metadata on demand without persisting it or exposing a token, tracking, social image or form', async () => {
    const row = await make();
    const name = `${'Long 🌊 '.repeat(45)}<script>alert(1)</script>`;
    fetchMock.mockResolvedValueOnce(
      Response.json({
        title: name,
        thumbnail_url: 'https://i.scdn.co/image/example',
        html: 'unsafe-embed',
      })
    );
    const response = await open(row.token);
    expect(response.status).toBe(200);
    expect(fetchCache).toBe('force-no-store');
    expect(toRecordedAddress(`/playlists/draft/${row.token}`)).toBe(
      '/playlists/draft/[token]'
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex, nofollow');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toContain(
      "form-action 'none'"
    );
    const body = await response.text();
    expect(body).toContain('noindex, nofollow');
    expect(body).toContain('Long 🌊');
    expect(body).toContain('&lt;script&gt;');
    expect(body).toContain('https://i.scdn.co/image/example');
    expect(body).toContain('object-fit:contain');
    expect(body).toContain('loading="lazy" referrerpolicy="no-referrer"');
    expect(body).toContain(
      `https://open.spotify.com/embed/playlist/${playlistId}`
    );
    expect(body).not.toMatch(
      /unsafe-embed|<form|ld\+json|\bog:|twitter:|alert\(1\)<|localStorage|document.cookie|fetch\(/
    );
    expect(body).not.toContain(row.token);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(link)}`,
      expect.objectContaining({ redirect: 'error', cache: 'no-store' })
    );
    const stored = JSON.stringify(
      (await pg.query('SELECT * FROM playlist_drafts')).rows
    );
    expect(stored).not.toMatch(/ignored|thumbnail|Long 🌊|i.scdn|email/);
    expect(stored).not.toContain(row.token);
    await disableDraft(staff, row.id);
    await notFound(row.token);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('keeps the typed name and Listen link on deadline or deletion, and rejects other image hosts', async () => {
    const { token } = await make();
    fetchMock
      .mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json({
          title: 'Safe title',
          thumbnail_url: 'https://i.scdn.co.example.test/cover',
        })
      );
    for (const browser of ['Instagram', 'TikTok']) {
      const response = await open(token, `Mozilla/5.0 (iPhone) ${browser}`);
      const body = await response.text();
      expect(response.status).toBe(200);
      expect(body).toContain(data.title);
      expect(body).toContain(`class="listen" href="${link}"`);
    }
    expect(await (await open(token)).text()).not.toContain('<img');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it('refuses non-playlists and email addresses', async () => {
    for (const invalid of [
      { link: link.replace('playlist', 'track') },
      { link: `${link}/more` },
      { link: link.replace('spotify.com', 'spotify.com.example.test') },
      { curator: 'example@example.test' },
      { title: ' ' },
    ])
      expect(await createDraft(staff, { ...data, ...invalid })).toBeNull();
    expect(await listDrafts(staff)).toEqual([]);
  });
  it('prevents direct reads and writes outside a system session', async () => {
    await make();
    await pg.exec('SET ROLE visitor');
    try {
      expect((await pg.query('SELECT * FROM playlist_drafts')).rows).toEqual(
        []
      );
      expect(
        (
          await pg.query(
            'UPDATE playlist_drafts SET disabled_at=now() RETURNING id'
          )
        ).rows
      ).toEqual([]);
    } finally {
      await pg.exec('RESET ROLE');
    }
  });
  it('blocks a signed-in artist at the page and each action', async () => {
    const row = await make();
    auth.page.mockRejectedValueOnce(new Error('redirect'));
    auth.action.mockResolvedValue(new Response(null, { status: 403 }));
    await expect(
      PlaylistDraftsPage({ searchParams: Promise.resolve({ tab: 'drafts' }) })
    ).rejects.toThrow('redirect');
    await expect(createPlaylistDraft(new FormData())).rejects.toThrow(
      'verification'
    );
    await expect(copyPlaylistDraft(row.id)).rejects.toThrow('verification');
    await expect(switchOffPlaylistDraft(row.id)).rejects.toThrow(
      'verification'
    );
    expect(auth.action).toHaveBeenCalledWith({ session: 'fresh' });
    expect(await listDrafts(staff)).toHaveLength(1);
  });
});
