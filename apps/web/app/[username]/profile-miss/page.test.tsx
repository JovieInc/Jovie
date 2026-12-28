import { notFound } from 'next/navigation';
import { prerenderToNodeStream } from 'react-dom/static';
import { describe, expect, it, vi } from 'vitest';
import ProfileMissPage, { generateStaticParams, metadata } from './page';

// Next builds App Router code with this `next/dynamic`; Vitest resolves the
// Pages Router one, which renders nothing on the server.
vi.mock('next/dynamic', async () => {
  const actual = await vi.importActual<
    typeof import('next/dist/shared/lib/app-dynamic')
  >('next/dist/shared/lib/app-dynamic');
  const nested = actual.default as unknown as {
    default?: typeof actual.default;
  };
  return { default: nested.default ?? actual.default };
});

describe('profile miss destination', () => {
  it('emits the canonical 404 and the site header during prerender', async () => {
    expect(generateStaticParams()).toEqual([]);

    const navigation =
      await vi.importActual<typeof import('next/navigation')>(
        'next/navigation'
      );
    vi.mocked(notFound).mockImplementationOnce(navigation.notFound);

    // As in Next, wait for the 404's split-out shell before reading the HTML.
    const { prelude } = await prerenderToNodeStream(<ProfileMissPage />, {
      onError: error => (error as { digest?: string }).digest,
    });
    let html = '';
    for await (const chunk of prelude) html += chunk;

    expect(html).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(html).toMatch(/<header[^>]*data-testid="header-nav"/);
    expect(html).toContain('data-testid="not-found"');
    expect(html).toContain('We can&#x27;t find that page.');
  });

  it('clears inherited indexing directives and leaves noindex to Next', () => {
    expect(metadata).toEqual({ title: { absolute: 'Jovie' }, robots: null });
  });
});
