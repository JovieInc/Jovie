import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ArtistProfileHeroProfile } from './ArtistProfileHeroProfile';
import meta from './ArtistProfileHeroProfile.stories';

// The hero loads the profile on demand; have it ready before the first render.
beforeAll(() => import('./ArtistProfileHeroScreen'));

describe('ArtistProfileHeroProfile', () => {
  it('shows the shared demo profile as one labelled picture nobody can tab into', async () => {
    render(<ArtistProfileHeroProfile {...meta.args} />);
    const { artist } = getIvoProfileFixture(false);
    const picture = screen.getByRole('img', { name: meta.args.label });
    await waitFor(() => expect(picture).toHaveTextContent(artist.name));
    expect(picture).toHaveTextContent(`jov.ie/${artist.handle}`);
    expect(picture).toHaveTextContent('Night Ferry');
    expect(picture.firstElementChild).toHaveAttribute('inert');
    expect(picture.firstElementChild).toHaveAttribute(
      'data-marketing-heading-matrix-decorative'
    );
  });
});
