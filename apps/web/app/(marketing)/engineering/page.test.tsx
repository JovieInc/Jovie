import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineeringIndex } from '@/components/marketing/engineering/EngineeringPublication';
import { getPublishedEngineeringStories } from '@/lib/engineering-publication';
import { GET as jsonFeed } from './feed.json/route';
import { GET as atomFeed } from './feed.xml/route';
import EngineeringIndexPage, { generateMetadata } from './page';

vi.unmock('next/navigation');
vi.mock('@/lib/engineering-publication', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/engineering-publication')>()),
  getPublishedEngineeringStories: vi.fn(),
  hasPublishedEngineeringStories: async () =>
    (await getPublishedEngineeringStories()).length > 0,
}));

describe('engineering publication routes', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('temporarily redirects only the empty index and keeps both feeds readable', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-09-29T12:00:00Z'));
    vi.mocked(getPublishedEngineeringStories).mockResolvedValue([]);
    await expect(EngineeringIndexPage()).rejects.toMatchObject({
      digest: 'NEXT_REDIRECT;replace;/changelog;307;',
    });
    expect((await generateMetadata()).robots).toEqual({ index: false });

    const atom = await atomFeed();
    expect(atom.status).toBe(200);
    expect(atom.headers.get('content-type')).toContain('application/atom+xml');
    const xml = new DOMParser().parseFromString(await atom.text(), 'text/xml');
    expect(xml.documentElement.localName).toBe('feed');
    expect(xml.documentElement.namespaceURI).toBe(
      'http://www.w3.org/2005/Atom'
    );
    expect(xml.querySelectorAll('entry')).toHaveLength(0);

    const json = await jsonFeed();
    expect(json.status).toBe(200);
    expect(json.headers.get('content-type')).toContain('application/feed+json');
    expect(await json.json()).toMatchObject({
      version: 'https://jsonfeed.org/version/1.1',
      items: [],
    });
  });

  it('restores the index as soon as the published selector returns a story', async () => {
    const stories = [
      { slug: 'first-story', body: '', source: null, issues: [] },
    ];
    vi.mocked(getPublishedEngineeringStories).mockResolvedValue(stories);
    const page = await EngineeringIndexPage();
    expect(page.type).toBe(EngineeringIndex);
    expect(page.props.stories).toEqual(stories);
    expect((await generateMetadata()).robots).toBeUndefined();
  });
});
