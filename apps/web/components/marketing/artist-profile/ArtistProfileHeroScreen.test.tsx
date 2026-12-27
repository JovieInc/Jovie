import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ArtistProfileHeroScreen } from './ArtistProfileHeroScreen';

describe('ArtistProfileHeroScreen', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the shared demo artist with Night Ferry out, and no page heading', () => {
    const { container } = render(<ArtistProfileHeroScreen />);
    const { artist } = getIvoProfileFixture(false);
    expect(container).toHaveTextContent(artist.name);
    expect(container).toHaveTextContent(`jov.ie/${artist.handle}`);
    expect(container).toHaveTextContent('Night Ferry');
    expect(
      decodeURIComponent(
        screen.getByTestId('profile-featured-shelf-art').getAttribute('src') ??
          ''
      )
    ).toContain('/images/demo/artwork-3.png');
    expect(
      container.querySelector(
        'a[href="/artist"], a[href="/artist/night-ferry"]'
      )
    ).toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('sends the same picture whatever the clock says, so it hydrates cleanly', () => {
    const htmlAt = (iso: string) => {
      vi.useFakeTimers({ now: new Date(iso) });
      return renderToStaticMarkup(<ArtistProfileHeroScreen />);
    };
    const html = htmlAt('2026-04-15T16:00:00.000Z');
    expect(html).toContain('Night Ferry');
    expect(htmlAt('2027-06-01T12:00:00.000Z')).toBe(html);
  });
});
