import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileCompactCredit } from './ProfileCompactCredit';

describe('ProfileCompactCredit (JOV-17925)', () => {
  it('shows the Jovie mark on a free profile', async () => {
    const { container } = render(
      <ProfileCompactCredit artistHandle='timwhite' />
    );
    await expectNoA11yViolations(container);
    expect(screen.getByTestId('profile-jovie-branding')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-proof-claim-bar')).toBeNull();
  });

  it('lets the claim line be the only credit on a proof profile', async () => {
    const { container } = render(
      <ProfileCompactCredit
        artistHandle='timwhite'
        proofClaimCta={{ href: '/timwhite/claim', label: 'Claim yours' }}
      />
    );
    expect(screen.getByTestId('profile-proof-claim-bar-cta')).toHaveAttribute(
      'href',
      '/timwhite/claim'
    );
    expect(screen.queryByTestId('profile-jovie-branding')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('renders nothing when branding is removed', () => {
    const { container } = render(
      <ProfileCompactCredit artistHandle='timwhite' hideJovieBranding />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
