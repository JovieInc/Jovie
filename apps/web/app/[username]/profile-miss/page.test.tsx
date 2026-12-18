import { notFound } from 'next/navigation';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ProfileMissPage, { generateStaticParams, metadata } from './page';

describe('profile miss destination', () => {
  it('emits the canonical 404 and the site header during prerender', async () => {
    expect(generateStaticParams()).toEqual([]);

    const navigation =
      await vi.importActual<typeof import('next/navigation')>(
        'next/navigation'
      );
    vi.mocked(notFound).mockImplementationOnce(navigation.notFound);

    const html = renderToString(<ProfileMissPage />);

    expect(html).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(html).toMatch(/<header[^>]*data-testid="header-nav"/);
    expect(html).toContain('data-testid="not-found"');
    expect(html).toContain('We can&#x27;t find that page.');
  });

  it('clears inherited indexing directives and leaves noindex to Next', () => {
    expect(metadata).toEqual({ title: { absolute: 'Jovie' }, robots: null });
  });
});
