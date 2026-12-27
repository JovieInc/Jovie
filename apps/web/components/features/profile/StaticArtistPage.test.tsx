import { render, screen } from '@testing-library/react';
import { use } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ProfilePhoneTransferContext } from './profile-phone-transfer-context';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';
import { StaticArtistPage } from './StaticArtistPage';

vi.mock('@/features/profile/templates/ProfileCompactTemplate', () => ({
  ProfileCompactTemplate: ({
    smsEnabled,
    catalogLoadFailed,
    proofClaim,
    claimFooterHref,
    claimFooterLabel,
    releaseCredits,
    creditSegments,
    showPreviewLabel,
  }: {
    readonly smsEnabled?: boolean;
    readonly catalogLoadFailed?: boolean;
    readonly proofClaim?: boolean;
    readonly claimFooterHref?: string | null;
    readonly claimFooterLabel?: string;
    readonly releaseCredits?: readonly { readonly label: string }[];
    readonly creditSegments?: readonly { readonly type: string }[];
    readonly showPreviewLabel?: boolean;
  }) => (
    <div
      data-testid='mock-compact-template'
      data-sms={String(smsEnabled)}
      data-phone-handle={use(ProfilePhoneTransferContext)}
      data-catalog-load-failed={catalogLoadFailed ? 'true' : 'false'}
      data-proof-claim={proofClaim ? 'true' : 'false'}
      data-claim-footer-href={claimFooterHref ?? ''}
      data-claim-footer-label={claimFooterLabel ?? ''}
      data-show-preview-label={showPreviewLabel === false ? 'false' : 'true'}
      data-release-credits={(releaseCredits ?? []).map(g => g.label).join('|')}
      data-credit-segments={(creditSegments ?? [])
        .map(segment => segment.type)
        .join('|')}
    />
  ),
}));

describe('StaticArtistPage', () => {
  it.each([false, true])(
    'passes the server SMS decision independently of engagement: %s',
    smsEnabled => {
      render(
        <StaticArtistPage
          mode='profile'
          artist={PROFILE_STORY_ARTIST}
          socialLinks={[]}
          contacts={[]}
          subtitle='Artist profile'
          showBackButton={false}
          enableDynamicEngagement
          smsEnabled={smsEnabled}
        />
      );
      expect(screen.getByTestId('mock-compact-template')).toHaveAttribute(
        'data-sms',
        String(smsEnabled)
      );
    }
  );

  it.each(['full-public', 'compact-preview'] as const)(
    'scopes public utilities only in the full public presentation (%s)',
    presentation => {
      render(
        <StaticArtistPage
          mode='profile'
          artist={PROFILE_STORY_ARTIST}
          socialLinks={[]}
          contacts={[]}
          subtitle='Artist profile'
          showBackButton={false}
          utilities='phone'
          presentation={presentation}
        />
      );
      const template = screen.getByTestId('mock-compact-template');
      if (presentation === 'full-public') {
        expect(template).toHaveAttribute(
          'data-phone-handle',
          PROFILE_STORY_ARTIST.handle
        );
      } else {
        expect(template).not.toHaveAttribute('data-phone-handle');
      }
    }
  );

  it('forwards a bare compact preview without its label', () => {
    render(
      <StaticArtistPage
        mode='profile'
        artist={PROFILE_STORY_ARTIST}
        socialLinks={[]}
        contacts={[]}
        subtitle='Artist profile'
        showBackButton={false}
        presentation='compact-preview'
        showPreviewLabel={false}
      />
    );
    expect(screen.getByTestId('mock-compact-template')).toHaveAttribute(
      'data-show-preview-label',
      'false'
    );
  });

  it('forwards catalog load failure instead of an empty catalog', () => {
    render(
      <StaticArtistPage
        mode='listen'
        artist={PROFILE_STORY_ARTIST}
        socialLinks={[]}
        contacts={[]}
        subtitle='Artist profile'
        showBackButton={false}
        catalogLoadFailed
        releases={[]}
      />
    );
    expect(screen.getByTestId('mock-compact-template')).toHaveAttribute(
      'data-catalog-load-failed',
      'true'
    );
  });

  it('forwards the proof-to-claim footer onto the compact template', () => {
    render(
      <StaticArtistPage
        mode='profile'
        artist={PROFILE_STORY_ARTIST}
        socialLinks={[]}
        contacts={[]}
        subtitle='Artist profile'
        showBackButton={false}
        showClaimFooter
        claimFooterHref='/waitlist?campaign=proof-to-claim'
        claimFooterLabel='Request access'
        proofClaim
      />
    );
    const template = screen.getByTestId('mock-compact-template');
    expect(template).toHaveAttribute('data-proof-claim', 'true');
    expect(template).toHaveAttribute(
      'data-claim-footer-href',
      '/waitlist?campaign=proof-to-claim'
    );
    expect(template).toHaveAttribute(
      'data-claim-footer-label',
      'Request access'
    );
  });

  it('forwards release credits onto the compact template', () => {
    render(
      <StaticArtistPage
        mode='profile'
        artist={PROFILE_STORY_ARTIST}
        socialLinks={[]}
        contacts={[]}
        subtitle='Artist profile'
        showBackButton={false}
        releaseCredits={[
          {
            role: 'producer',
            label: 'Producer',
            entries: [
              {
                artistId: 'artist-2',
                name: 'Guest Producer',
                handle: null,
                role: 'producer',
                position: 0,
              },
            ],
          },
        ]}
      />
    );
    expect(screen.getByTestId('mock-compact-template')).toHaveAttribute(
      'data-release-credits',
      'Producer'
    );
  });

  it('forwards selected-credit segments onto the compact template (JOV-6199)', () => {
    render(
      <StaticArtistPage
        mode='profile'
        artist={PROFILE_STORY_ARTIST}
        socialLinks={[]}
        contacts={[]}
        subtitle='Artist profile'
        showBackButton={false}
        creditSegments={[
          { type: 'text', text: 'Credited on "' },
          {
            type: 'release',
            text: 'Neon Circuit',
            href: '/timwhite/neon-circuit',
          },
          { type: 'text', text: '".' },
        ]}
      />
    );
    expect(screen.getByTestId('mock-compact-template')).toHaveAttribute(
      'data-credit-segments',
      'text|release|text'
    );
  });
});
