import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProfileCompactCredit } from './ProfileCompactCredit';

describe('ProfileCompactCredit (JOV-17925)', () => {
  it('shows the Jovie mark on a free profile', () => {
    render(<ProfileCompactCredit artistHandle='timwhite' />);
    expect(screen.getByTestId('profile-jovie-branding')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-proof-claim-bar')).toBeNull();
  });

  it('lets the claim line be the only credit on a proof profile', () => {
    render(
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
  });

  it('renders nothing when branding is removed', () => {
    const { container } = render(
      <ProfileCompactCredit artistHandle='timwhite' hideJovieBranding />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
