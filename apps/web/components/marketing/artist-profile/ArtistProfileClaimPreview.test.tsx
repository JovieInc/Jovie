import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ONBOARDING_STEPS } from '@/features/dashboard/organisms/onboarding-v2/shared/types';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistProfileClaimPreview } from './ArtistProfileClaimPreview';

describe('ArtistProfileClaimPreview', () => {
  it('keeps the fixture form inert inside the accessible preview', () => {
    render(<ArtistProfileClaimPreview />);

    const preview = screen.getByRole('img', {
      name: /jov\.ie\/tim ready to claim/i,
    });
    expect(preview.querySelector('p')).toHaveTextContent(
      ONBOARDING_STEPS[0].title
    );
    expect(preview.querySelector('h1')).toBeNull();
    const input = preview.querySelector('input[name="username"]');
    expect(input).toHaveValue(TIM_WHITE_PROFILE.publicProfileHandle);
    expect(input?.closest('[inert]')).toBeInTheDocument();
  });

  it('ignores a submit attempt on the inert fixture form', () => {
    render(<ArtistProfileClaimPreview />);

    const form = screen
      .getByRole('img', { name: /jov\.ie\/tim ready to claim/i })
      .querySelector('form');

    expect(form).not.toBeNull();
    expect(() => fireEvent.submit(form as HTMLFormElement)).not.toThrow();
  });

  it('has no axe violations', async () => {
    const { container } = render(<ArtistProfileClaimPreview />);
    await expectNoA11yViolations(container);
  });
});
