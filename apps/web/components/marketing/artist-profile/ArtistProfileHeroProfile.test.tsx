import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getIvoProfileFixture } from '@/components/features/demo/demo-ivo-profile-fixture';
import { ArtistProfileHeroProfile } from './ArtistProfileHeroProfile';
import meta from './ArtistProfileHeroProfile.stories';

describe('ArtistProfileHeroProfile', () => {
  it('shows the shared demo profile as one labelled picture nobody can tab into', () => {
    render(<ArtistProfileHeroProfile {...meta.args} />);
    const { artist } = getIvoProfileFixture(false);
    const picture = screen.getByRole('img', { name: meta.args.label });
    expect(picture).toHaveTextContent(artist.name);
    expect(picture).toHaveTextContent(`jov.ie/${artist.handle}`);
    expect(picture).toHaveTextContent('Night Ferry');
    expect(picture.firstElementChild).toHaveAttribute('inert');
  });
});
