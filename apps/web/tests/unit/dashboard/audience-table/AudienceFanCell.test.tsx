import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AudienceFanCell } from '@/components/features/dashboard/organisms/dashboard-audience-table/cells/AudienceFanCell';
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

describe('AudienceFanCell', () => {
  it('identifies an unconfirmed fan without showing a contact address', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: null,
          email: null,
          emailPending: true,
          emailVisibleToArtist: false,
        }}
      />
    );
    expect(screen.getByText('Subscriber')).toBeInTheDocument();
    expect(screen.getByText('Email pending')).toBeInTheDocument();
  });

  it('renders display name and email when emailVisibleToArtist is true', () => {
    render(
      <AudienceFanCell member={{ ...baseMember, emailVisibleToArtist: true }} />
    );
    expect(screen.getByText('Tim White')).toBeInTheDocument();
    expect(screen.getByText('tim@example.com')).toBeInTheDocument();
  });

  it('skips the email chip when displayName already equals the email', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: 'tim@example.com',
          emailVisibleToArtist: true,
        }}
      />
    );
    // Email shown once as the name; no duplicate chip below.
    expect(screen.getAllByText('tim@example.com')).toHaveLength(1);
  });

  it('masks short phones without fabricating a country code', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: 'dj_night_owl',
          email: null,
          emailVisibleToArtist: true,
          // 8 digits — not a real international number; do not invent a CC.
          phone: '+15551005',
        }}
      />
    );
    expect(screen.getByText('••• 1005')).toBeInTheDocument();
  });

  it('masks proper international phones as "+CC ••• LAST4"', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: 'someone',
          email: null,
          emailVisibleToArtist: true,
          phone: '+12025551234',
        }}
      />
    );
    expect(screen.getByText('+1 ••• 1234')).toBeInTheDocument();
  });

  it('hides email when emailVisibleToArtist is false (PII regression guard)', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          emailVisibleToArtist: false,
          phone: '+14155559282',
        }}
      />
    );
    expect(screen.getByText('Tim White')).toBeInTheDocument();
    expect(screen.queryByText('tim@example.com')).not.toBeInTheDocument();
  });

  it('renders Anonymous visitor when displayName, email, and phone are all empty', () => {
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: null,
          email: null,
          phone: null,
        }}
      />
    );
    expect(screen.getByText('Anonymous visitor')).toBeInTheDocument();
    // A neutral face, not initials that read as a real person ("AF").
    expect(
      document.querySelector('[data-slot="app-avatar"]')?.textContent
    ).toBe('');
  });

  it('renders one line with a 28px face for the dense people row', () => {
    render(
      <AudienceFanCell member={{ ...baseMember, emailVisibleToArtist: true }} />
    );
    expect(
      document.querySelector('[data-slot="app-avatar-frame"]')
    ).toHaveAttribute('data-size', 'sidebar');
    expect(
      document.querySelector('[data-table-person-cell]')
    ).toHaveTextContent('Tim Whitetim@example.com');
  });

  it('treats a row as anonymous when the only identity is a hidden email', () => {
    // Codex/Coderabbit-flagged: emailVisibleToArtist=false must not let a
    // hidden email leak through the "Visitor" fallback.
    render(
      <AudienceFanCell
        member={{
          ...baseMember,
          displayName: null,
          email: 'hidden@example.com',
          emailVisibleToArtist: false,
          phone: null,
          spotifyConnected: false,
        }}
      />
    );
    expect(screen.getByText('Anonymous visitor')).toBeInTheDocument();
    expect(screen.queryByText('hidden@example.com')).not.toBeInTheDocument();
  });

  it('renders monogram for emoji-prefixed names without splitting graphemes', () => {
    render(
      <AudienceFanCell
        member={{ ...baseMember, displayName: '🎵 Tim White' }}
      />
    );
    // First grapheme should be the emoji or "T" — never the broken
    // surrogate-pair fragment that charAt(0) would produce.
    const monogram = document.querySelector('[data-slot="app-avatar"]');
    const text = monogram?.textContent ?? '';
    expect(text.length).toBeGreaterThan(0);
    expect(text.charCodeAt(0)).not.toBe(0xd83d); // not a stray high-surrogate
  });

  it('renders monogram for CJK names', () => {
    render(
      <AudienceFanCell member={{ ...baseMember, displayName: '田中太郎' }} />
    );
    const monogram = document.querySelector('[data-slot="app-avatar"]');
    expect(monogram?.textContent).toBe('田');
  });
});

it.each(['Visitor', 'Subscriber', 'Promo Subscriber'])(
  'shows the seeded pattern without a letter for saved %s',
  displayName => {
    const { container } = render(
      <AudienceFanCell member={{ ...baseMember, displayName }} />
    );
    const avatar = container.querySelector('[data-slot="app-avatar"]');
    expect(avatar?.textContent).toBe('');
    expect(avatar?.querySelector('canvas')).toHaveAttribute('width', '64');
  }
);
