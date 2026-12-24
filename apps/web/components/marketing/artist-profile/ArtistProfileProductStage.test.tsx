import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PROFILE_STAGE } from '@/data/marketingShowcaseSpecCopy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistProfileProductStage } from './ArtistProfileProductStage';

describe('ArtistProfileProductStage', () => {
  it('shows one captured sheet on the app surface', async () => {
    const { container } = render(
      <ArtistProfileProductStage
        size='sheet'
        scenarioId='demo-artist-profile-signup-mobile'
        alt='Get updates sheet'
      />
    );
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(
      container.querySelector('.ap-stage__surface img')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('carries a phone capture beside the wide one, both lazy', () => {
    render(<ArtistProfileProductStage size='wide' {...PROFILE_STAGE} />);
    const pictures = screen.getAllByRole('img');
    expect(pictures.map(picture => picture.getAttribute('alt'))).toEqual([
      PROFILE_STAGE.alt,
      PROFILE_STAGE.phone.alt,
    ]);
    for (const picture of pictures)
      expect(picture).toHaveAttribute('loading', 'lazy');
  });
});
