import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ArtistProfileHeroScreen } from './ArtistProfileHeroScreen';

describe('ArtistProfileHeroScreen', () => {
  it('shows the shared demo artist with Night Ferry out, and no page heading', () => {
    const { container } = render(<ArtistProfileHeroScreen />);
    const { artist } = getIvoProfileFixture(false);
    expect(container).toHaveTextContent(artist.name);
    expect(container).toHaveTextContent(`jov.ie/${artist.handle}`);
    expect(container).toHaveTextContent('Night Ferry');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});
