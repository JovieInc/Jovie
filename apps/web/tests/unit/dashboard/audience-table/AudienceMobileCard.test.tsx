import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AudienceMobileCard } from '@/components/organisms/table';
import type { AudienceMember } from '@/types';

const baseMember: AudienceMember = {
  id: '1',
  type: 'email',
  displayName: 'Tim White',
  locationLabel: '',
  geoCity: null,
  geoCountry: null,
  visits: 1,
  engagementScore: 50,
  intentLevel: 'medium',
  latestActions: [],
  referrerHistory: [],
  utmParams: {},
  email: 'tim@example.com',
  emailVisibleToArtist: true,
  phone: null,
  spotifyConnected: false,
  purchaseCount: 0,
  tipAmountTotalCents: 0,
  tipCount: 0,
  tags: [],
  deviceType: null,
  lastSeenAt: null,
};

describe('AudienceMobileCard', () => {
  it('uses the same anonymous fallback as the desktop fan cell when the only identity is a gated email', () => {
    render(
      <AudienceMobileCard
        member={{
          ...baseMember,
          displayName: null,
          email: 'hidden@example.com',
          emailVisibleToArtist: false,
        }}
        mode='members'
        onTap={vi.fn()}
      />
    );

    expect(screen.getByText('Anonymous visitor')).toBeInTheDocument();
    expect(screen.queryByText('hidden@example.com')).not.toBeInTheDocument();
  });

  it.each([null, '+14155550123'])(
    'hides contact copying when sharing is denied even with phone %s and an action handler',
    phone => {
      render(
        <AudienceMobileCard
          member={{
            ...baseMember,
            displayName: null,
            email: 'hidden@example.com',
            emailVisibleToArtist: false,
            phone,
          }}
          mode='members'
          onTap={vi.fn()}
          onAction={vi.fn()}
        />
      );

      expect(
        screen.queryByRole('button', { name: /copy contact/i })
      ).toBeNull();
    }
  );

  it('keeps the primary row tap target active when no shared contact details are available', () => {
    const onTap = vi.fn();
    const member = {
      ...baseMember,
      email: null,
      phone: null,
    };

    render(<AudienceMobileCard member={member} mode='members' onTap={onTap} />);

    fireEvent.click(screen.getByLabelText(/view details for tim white/i));
    expect(onTap).toHaveBeenCalledWith(member);
  });
});
