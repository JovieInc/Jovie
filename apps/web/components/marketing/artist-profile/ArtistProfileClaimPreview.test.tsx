import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { ArtistProfileClaimPreview } from './ArtistProfileClaimPreview';

describe('ArtistProfileClaimPreview', () => {
  it('keeps the fixture form inert inside the accessible preview', () => {
    render(<ArtistProfileClaimPreview />);

    const preview = screen.getByRole('img', {
      name: /jov\.ie\/tim ready to claim/i,
    });
    const input = preview.querySelector('input[name="username"]');
    expect(input).toHaveValue(TIM_WHITE_PROFILE.publicProfileHandle);
    expect(input?.closest('[inert]')).toBeInTheDocument();
  });
});
