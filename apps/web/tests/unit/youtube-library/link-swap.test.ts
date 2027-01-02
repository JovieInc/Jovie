import { describe, expect, it } from 'vitest';
import {
  applyYouTubeLink,
  approvalFromPlan,
  createMemoryYouTubeLinkStore,
  rollbackYouTubeLink,
  sourceVersionFor,
  YOUTUBE_LINK_WRITE_SCOPE,
  type YouTubeVideoSnippetRecord,
} from '@/lib/youtube-library/link-apply';
import {
  scanVideoLinks,
  summarizeChannelLinks,
  type VideoLink,
} from '@/lib/youtube-library/link-scan';
import {
  onlyTheseLinksChanged,
  planVideoLinkSwap,
  swapAsLinkPlan,
  videosSwappablePerDay,
} from '@/lib/youtube-library/link-swap';
import { LINK_SWAP_CASES, type LinkSwapCase } from './link-swap.cases';

type Scan = typeof scanVideoLinks;
type Plan = (input: {
  readonly description: string;
  readonly targets: LinkSwapCase['targets'];
}) => string | { readonly blocked: string };

const real: Plan = input => {
  const plan = planVideoLinkSwap(input);
  return plan.ok ? plan.proposed : { blocked: plan.reason };
};

/** Names of the cases a scanner or planner gets wrong. */
function failures(scan: Scan, plan: Plan): string[] {
  return LINK_SWAP_CASES.filter(item => {
    const links = scan(item.description).map(l => [l.raw, l.treatment]);
    return (
      JSON.stringify(links) !== JSON.stringify(item.links) ||
      JSON.stringify(plan(item)) !== JSON.stringify(item.expected)
    );
  }).map(item => item.name);
}

describe('YouTube link swap test set', () => {
  it.each(LINK_SWAP_CASES)('$name', item => {
    expect(
      scanVideoLinks(item.description).map(l => [l.raw, l.treatment])
    ).toEqual(item.links);
    expect(real(item)).toEqual(item.expected);
  });

  const retreat =
    (change: (link: VideoLink) => VideoLink): Scan =>
    text =>
      scanVideoLinks(text).map(change);
  const faults: readonly (readonly [string, Scan, Plan])[] = [
    [
      'replaces the first match instead of the exact spot',
      scanVideoLinks,
      input => {
        const safe = real(input);
        if (typeof safe !== 'string') return safe;
        return input.targets.reduce(
          (text, t) => text.replace(t.raw, t.jovieUrl),
          input.description
        );
      },
    ],
    [
      'swaps links that pay the creator',
      retreat(l =>
        l.keepReason === 'affiliate' ? { ...l, treatment: 'swap' } : l
      ),
      real,
    ],
    [
      'swaps a license credit',
      retreat(l =>
        l.keepReason === 'credit-text' ? { ...l, treatment: 'swap' } : l
      ),
      real,
    ],
    [
      'matches songs by title and ignores their identity',
      scanVideoLinks,
      input => {
        const key = new Map(
          scanVideoLinks(input.description).map(l => [l.raw, l.sourceKey])
        );
        return real({
          ...input,
          targets: input.targets.map(t => ({
            ...t,
            sourceKey: key.get(t.raw) ?? t.sourceKey,
          })),
        });
      },
    ],
    [
      'treats every guess as the creator’s yes',
      scanVideoLinks,
      input =>
        real({
          ...input,
          targets: input.targets.map(t => ({ ...t, confirmedByCreator: true })),
        }),
    ],
    [
      'tidies white space around the edit',
      scanVideoLinks,
      input => {
        const out = real(input);
        return typeof out === 'string' ? out.trim() : out;
      },
    ],
    [
      'drops campaign tags',
      scanVideoLinks,
      input => {
        const out = real(input);
        return typeof out === 'string'
          ? out.replace(/&utm_[a-z]+=[^&\s)]+/g, '')
          : out;
      },
    ],
    [
      'counts characters instead of bytes',
      scanVideoLinks,
      input => {
        const out = real(input);
        return typeof out !== 'string' &&
          out.blocked === 'description-too-long' &&
          input.description.length < 5000
          ? input.description
          : out;
      },
    ],
    ['misses the second link', text => scanVideoLinks(text).slice(0, 1), real],
  ];
  it('passes as built', () => {
    expect(failures(scanVideoLinks, real)).toEqual([]);
  });
  it.each(faults)('catches a planted fault: %s', (_name, scan, plan) => {
    expect(failures(scan, plan).length).toBeGreaterThan(0);
  });
});

describe('the last look before an edit', () => {
  const change = { start: 2, before: 'https://a', after: 'https://jov.ie/b' };
  it('accepts only the listed changes', () => {
    expect(
      onlyTheseLinksChanged('x https://a y', 'x https://jov.ie/b y', [change])
    ).toBe(true);
    expect(
      onlyTheseLinksChanged('x https://a y', 'x https://jov.ie/b Y', [change])
    ).toBe(false);
    expect(
      onlyTheseLinksChanged('x https://z y', 'x https://jov.ie/b y', [change])
    ).toBe(false);
  });
});

describe('channel count', () => {
  it('counts links and videos, and never a click', () => {
    const summary = summarizeChannelLinks([
      ...LINK_SWAP_CASES.slice(0, 2),
      { description: null },
      { description: 'https://jov.ie/l/a' },
    ]);
    expect(summary).toMatchObject({
      videosRead: 4,
      videosWithLinks: 3,
      links: 10,
      replaceable: 4,
      videosToChange: 2,
      already: 1,
    });
    expect(Object.keys(summary).join()).not.toMatch(/click|view|reach/i);
  });
  it('fits a whole video in one edit, 192 a day for everyone together', () => {
    expect(videosSwappablePerDay()).toBe(192);
    expect(videosSwappablePerDay(51)).toBe(0);
    expect(videosSwappablePerDay(-1)).toBe(0);
  });
});

describe('a swap through the approved write path', () => {
  const item = LINK_SWAP_CASES[1]!;
  const expected = item.expected as string;
  const planFor = (text: string) => swapAsLinkPlan(text, item.targets);
  function channel() {
    let live: YouTubeVideoSnippetRecord = {
      id: 'video',
      etag: 'v1',
      snippet: {
        title: 'Title',
        description: item.description,
        categoryId: '19',
        tags: ['van'],
      },
    };
    const writes: string[] = [];
    const set = (description: string) => {
      live = {
        ...live,
        etag: `v${Number(live.etag!.slice(1)) + 1}`,
        snippet: { ...live.snippet, description },
      };
    };
    return {
      writes,
      set,
      text: () => live.snippet.description,
      version: () => sourceVersionFor(live.snippet.description, live.etag),
      writer: {
        getVideo: async () => live,
        updateVideo: async (update: {
          etag: string | null;
          snippet: YouTubeVideoSnippetRecord['snippet'];
        }) => {
          if (update.etag !== live.etag) throw { status: 412 };
          expect(update.snippet.tags).toEqual(['van']);
          writes.push(update.snippet.description);
          set(update.snippet.description);
          return live;
        },
      },
    };
  }
  const run = (c: ReturnType<typeof channel>, approve = item.description) => {
    const store = createMemoryYouTubeLinkStore();
    const plan = planFor(approve);
    return {
      store,
      result: applyYouTubeLink({
        videoId: 'video',
        videoUrl: 'https://youtube.com/watch?v=video',
        expectedUrl: plan.expectedUrl,
        approval: approvalFromPlan({
          videoId: 'video',
          plan,
          sourceVersion: sourceVersionFor(approve, 'v1'),
        }),
        approvedBy: 'creator',
        auth: { state: 'ok', scopes: [YOUTUBE_LINK_WRITE_SCOPE] },
        writer: c.writer,
        store,
        planFor,
      }),
    };
  };

  it('asks for the scope YouTube requires to edit a description', () => {
    expect(YOUTUBE_LINK_WRITE_SCOPE).toBe(
      'https://www.googleapis.com/auth/youtube.force-ssl'
    );
  });
  it('writes once, reads back, and can put the exact old text back', async () => {
    const c = channel();
    const { store, result } = run(c);
    expect(await result).toMatchObject({ ok: true, status: 'verified' });
    expect(c.writes).toEqual([expected]);
    const operation = await store.load('video');
    expect(
      await rollbackYouTubeLink({
        videoId: 'video',
        operationKey: operation!.idempotencyKey,
        sourceVersion: c.version(),
        approvedBy: 'creator',
        writer: c.writer,
        store,
      })
    ).toEqual({ ok: true });
    expect(c.text()).toBe(item.description);
  });
  it('stops when the description was edited after the creator looked', async () => {
    const c = channel();
    c.set(`${item.description}\nP.S. new line`);
    expect(await run(c).result).toMatchObject({ error: 'stale-approval' });
    expect(c.writes).toEqual([]);
    expect(c.text()).toBe(`${item.description}\nP.S. new line`);
  });
  it('writes nothing when one link in the list is unsafe', async () => {
    const bad = LINK_SWAP_CASES.find(i => i.name.startsWith('trap: an aff'))!;
    expect(swapAsLinkPlan(bad.description, bad.targets)).toMatchObject({
      status: 'unknown',
      action: 'none',
      proposedDescription: bad.description,
    });
  });
});
