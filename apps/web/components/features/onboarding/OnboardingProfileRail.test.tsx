import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import {
  advanceOnboardingProfileDraft,
  emptyOnboardingProfileDraft,
  onboardingRoleSchema,
} from '@/lib/onboarding/profile-draft';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingProfileRail } from './OnboardingProfileRail';
import { deriveProfileBuilderState } from './onboardingChatHelpers';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
  resolvePreviewArtist,
} from './onboardingProfileRailState';

vi.mock('@/features/profile/templates/ProfileCompactSurface', () => ({
  ProfileCompactSurface: ({
    dataTestId,
    artist,
    releases = [],
  }: {
    dataTestId?: string;
    artist: { tagline?: string };
    releases?: readonly { id: string; title: string }[];
  }) => (
    <div data-testid={dataTestId ?? 'profile-compact-surface'}>
      {artist.tagline}
      {releases.map(release => (
        <span key={release.id} data-testid='preview-release'>
          {release.title}
        </span>
      ))}
    </div>
  ),
}));

const CONFIRMED_STATE: OnboardingProfileBuilderState = {
  artist: {
    id: 'artist-1',
    name: 'Test Artist',
    url: 'https://open.spotify.com/artist/artist-1',
    imageUrl: 'https://i.scdn.co/image/test',
    followers: 12_300,
    genres: ['progressive house'],
    dspMatches: [
      {
        id: 'apple-music',
        label: 'Apple Music',
        platform: 'apple_music',
        url: 'https://music.apple.com/artist/test-artist',
      },
    ],
  },
  artistConfirmed: true,
  handleConfirmed: false,
  handle: 'testartist',
  socialLinks: [],
};

describe('OnboardingProfileRail', () => {
  it.each(['side', 'inline'] as const)(
    'renders the confirmed catalog in the %s preview',
    placement => {
      const output = {
        action: 'spotify_artist_confirmed',
        spotifyArtistId: 'artist-1',
        artist: {
          id: 'artist-1',
          name: 'Test Artist',
          url: 'https://open.spotify.com/artist/artist-1',
        },
        catalog: {
          total: 22,
          releases: [
            {
              id: 'album-new',
              title: 'Newest single',
              releaseType: 'single',
              releaseDate: '2026-08-14',
              artworkUrl: 'https://i.scdn.co/image/new',
              spotifyUrl: 'https://open.spotify.com/album/albumnew',
            },
          ],
        },
      };
      const state = deriveProfileBuilderState({
        handleDraft: null,
        selectedArtist: null,
        messages: [
          {
            id: 'assistant-confirm',
            role: 'assistant',
            parts: [
              {
                type: 'dynamic-tool',
                toolName: 'confirmSpotifyArtist',
                toolCallId: 'confirm',
                state: 'output-available',
                input: {},
                output,
              },
              // The confirm-artist turn always ships the handle card next to
              // the confirm output (JOV-10168), so the preview artist has a
              // real handle and the rail renders (JOV-10169: no fabricated
              // jov.ie/your-handle placeholder when it is still unknown).
              {
                type: 'dynamic-tool',
                toolName: 'checkHandle',
                toolCallId: 'handle',
                state: 'output-available',
                input: { handle: 'testartist' },
                output: {
                  action: 'check_handle',
                  handle: 'testartist',
                  summary: 'Checking @testartist.',
                },
              },
            ],
          } as UIMessage,
        ],
      });
      render(<OnboardingProfileRail state={state} placement={placement} />);
      expect(
        screen.getByTestId(
          placement === 'inline'
            ? 'onboarding-profile-rail-inline'
            : 'onboarding-profile-rail'
        )
      ).toHaveAttribute('data-catalog-releases', '1');
      expect(screen.getByTestId('preview-release')).toHaveTextContent(
        'Newest single'
      );
    }
  );

  it.each(
    onboardingRoleSchema.options.flatMap(role =>
      ['tool', 'metadata'].map(transport => ({ role, transport }))
    )
  )(
    'restores the $role draft from server $transport output',
    ({ role, transport }) => {
      const profileDraft = advanceOnboardingProfileDraft(
        emptyOnboardingProfileDraft(),
        {
          id: role,
          text: `I am a ${role} https://work.example I want a useful profile`,
        }
      );
      const output = { action: 'profile_draft_recorded', profileDraft };
      const message: UIMessage = {
        id: 'draft',
        role: 'assistant',
        parts:
          transport === 'tool'
            ? [
                {
                  type: 'dynamic-tool',
                  toolName: 'recordInterviewSignal',
                  toolCallId: 'draft',
                  state: 'output-available',
                  input: {},
                  output,
                },
              ]
            : [],
        metadata: transport === 'metadata' ? output : undefined,
      };
      expect(
        deriveProfileBuilderState({
          messages: [message],
          handleDraft: null,
          selectedArtist: null,
        }).profileDraft
      ).toEqual(profileDraft);
    }
  );
  it('shows the chosen non-music source and goal even with an earlier artist selection', () => {
    const profileDraft = advanceOnboardingProfileDraft(
      emptyOnboardingProfileDraft(),
      {
        id: 'founder',
        text: 'I am a founder https://company.example I want buyer contact',
      }
    );
    const state = { ...CONFIRMED_STATE, profileDraft };
    expect(resolvePreviewArtist(state)).toMatchObject({
      name: 'company.example',
      url: '',
      tagline: 'buyer contact',
    });
    render(<OnboardingProfileRail placement='inline' state={state} />);
    expect(
      screen.getByTestId('onboarding-profile-rail-inline')
    ).toHaveAttribute('data-onboarding-stage', 'review');
    expect(
      screen.queryByTestId('onboarding-dsp-match-strip')
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Draft preview. Not published.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Draft · /)).toBeNull();
    expect(screen.queryByText('Test Artist')).not.toBeInTheDocument();
  });
  it('keeps the desktop preview space when there is no artist yet', () => {
    const { rerender } = render(
      <OnboardingProfileRail
        state={{
          artist: null,
          artistConfirmed: false,
          handleConfirmed: false,
          handle: null,
          socialLinks: [],
        }}
      />
    );
    const rail = screen.getByTestId('onboarding-profile-rail');
    expect(rail).toHaveAttribute('data-preview-state', 'empty');
    expect(screen.getByText('Your Work Goes Here')).toBeVisible();
    expect(screen.queryByTestId('onboarding-phone-preview')).toBeNull();
    rerender(<OnboardingProfileRail state={CONFIRMED_STATE} />);
    expect(screen.getByTestId('onboarding-profile-rail')).toBe(rail);
    expect(rail).toHaveAttribute('data-preview-state', 'ready');
    expect(screen.queryByText('Your Work Goes Here')).toBeNull();
  });

  it('keeps the DSP match strip outside the phone preview', () => {
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);

    const rail = screen.getByTestId('onboarding-profile-rail');
    const phonePreview = screen.getByTestId('onboarding-phone-preview');
    const strip = screen.getByTestId('onboarding-dsp-match-strip');

    // Geometry (clear of Listen now at 1280x720 and 390x844) is asserted by
    // tests/e2e/storybook-onboarding-dsp-strip-clearance.spec.ts.
    expect(rail).toContainElement(strip);
    expect(rail).toHaveTextContent('12.3K Spotify followers');
    expect(rail).not.toHaveTextContent('source: enrichment');
    expect(phonePreview).not.toContainElement(strip);
    // The compact-surface double also prints the tagline. The caption under
    // the phone is the visible follower line.
    expect(
      screen.getByText(/12\.3K Spotify followers/, { selector: 'p' })
    ).toBeVisible();
    // No pipeline words in the preview (2026-10-31 golden-path walk).
    expect(screen.queryByText(/enrichment|\(source:/i)).toBeNull();
  });

  it('lets its shell place the inline rail at phone or compact desktop widths', () => {
    render(
      <OnboardingProfileRail placement='inline' state={CONFIRMED_STATE} />
    );

    const rail = screen.getByTestId('onboarding-profile-rail-inline');
    expect(rail).toBeInTheDocument();
    expect(rail).not.toHaveClass('lg:hidden');
  });

  it('lets keyboard users enter the side preview scroll region', async () => {
    const user = userEvent.setup();
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);

    await user.tab();

    expect(
      screen.getByRole('complementary', { name: 'Profile Preview' })
    ).toHaveFocus();
  });

  it('keeps the side-rail badge readable over light imagery (AA)', () => {
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);

    const badge = document.querySelector('[class*="bg-ink-on-media/60"]');
    expect(badge).not.toBeNull();
    expect(badge?.className).not.toContain('bg-ink-on-media/50');
  });

  // JOV-12045: the side rail hands its height down as a definite chain and
  // sizes the phone preview from the hero box, so the whole draft-profile
  // card fits the scrollport at rest instead of running past the fold.
  it('binds the side rail preview to the rail height so it fits at rest', () => {
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);

    const rail = screen.getByTestId('onboarding-profile-rail');
    expect(rail.className).toContain('h-full');

    const bento = document.querySelector(
      '[data-testid="onboarding-profile-bento"]'
    );
    expect(bento?.className).toContain('flex-1');
    expect(bento?.className).not.toContain('h-full');

    const phone = document.querySelector(
      '[data-device="mobile-web"]'
    )?.parentElement;
    expect(phone?.className).toContain('system-b-onboarding-rail-phone');
    expect(phone?.className).toContain('w-auto');

    const hero = document.querySelector('.system-b-onboarding-rail-hero');
    expect(hero).not.toBeNull();
  });

  it('does not add a container tab stop to the inline preview', async () => {
    const user = userEvent.setup();
    render(
      <>
        <OnboardingProfileRail placement='inline' state={CONFIRMED_STATE} />
        <button type='button'>Continue conversation</button>
      </>
    );

    await user.tab();

    expect(
      screen.getByRole('button', { name: 'Continue conversation' })
    ).toHaveFocus();
  });
});

describe('resolvePreviewArtist', () => {
  it('previews a claimed handle before any link is shared (Pen R6As7U)', () => {
    expect(
      resolvePreviewArtist({
        artist: null,
        artistConfirmed: false,
        handleConfirmed: false,
        handle: 'timwhite',
        socialLinks: [],
      })
    ).toEqual({ id: 'handle-timwhite', name: 'timwhite', url: '' });
    expect(
      resolvePreviewArtist({
        artist: null,
        artistConfirmed: false,
        handleConfirmed: false,
        handle: null,
        socialLinks: [],
      })
    ).toBeNull();
  });

  it('previews a handle-only profile once social links exist', () => {
    expect(
      resolvePreviewArtist({
        artist: null,
        artistConfirmed: false,
        handleConfirmed: false,
        handle: 'djnova',
        socialLinks: ['https://instagram.com/djnova'],
      })
    ).toEqual({ id: 'handle-djnova', name: 'djnova', url: '' });
  });

  it('hides the artist preview until a handle is known (JOV-10169: no jov.ie/your-handle flash)', () => {
    const pickedArtist = {
      artist: {
        id: 'sp-1',
        name: 'Greek',
        url: 'https://open.spotify.com/artist/sp-1',
      },
      artistConfirmed: true,
      handleConfirmed: false,
      handle: null,
      socialLinks: [],
    };
    expect(resolvePreviewArtist(pickedArtist)).toBeNull();
    expect(
      resolvePreviewArtist({ ...pickedArtist, handle: 'greek' })
    ).toMatchObject({ id: 'sp-1' });
  });
});

// JOV-7973: the side rail is a focusable scroll region, so it must own its
// Home/End keyboard scrolling (JOV-8844 reachability) instead of relying on
// the browser default, which the live chat's focus/keyboard layers can shadow
// mid-journey — leaving the rail at its bottom edge with the preview badge
// clipped at the scrollport top (golden-path toBeInViewport ratio 0.8125).
// 2026-11-08 production: the draft profile shouted at the artist with an
// all-caps eyebrow and badges. The rail chrome now forces no caps at all.
describe('OnboardingProfileRail casing (ASR-022)', () => {
  it('forces no text into all caps in the rail chrome', () => {
    render(<OnboardingProfileRail state={CONFIRMED_STATE} />);

    const rail = screen.getByTestId('onboarding-profile-rail');
    const shouting = Array.from(rail.querySelectorAll('[class]')).filter(el =>
      /(?:^|\s)uppercase(?:\s|$)/.test(el.getAttribute('class') ?? '')
    );
    expect(shouting.map(el => el.textContent)).toEqual([]);
    expect(
      screen.getByTestId('onboarding-profile-preview-badge')
    ).toHaveTextContent('Preview');
  });
});

describe('OnboardingProfileRail keyboard scrolling (JOV-7973)', () => {
  it('scrolls itself to the top edge on Home', async () => {
    const user = userEvent.setup();
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);
    const rail = screen.getByTestId('onboarding-profile-rail');
    const scrollTo = vi.fn();
    Object.defineProperty(rail, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });

    await user.type(rail, '{Home}');
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 0,
      behavior: 'auto',
    });
  });

  it('scrolls itself to the bottom edge on End', async () => {
    const user = userEvent.setup();
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);
    const rail = screen.getByTestId('onboarding-profile-rail');
    const scrollTo = vi.fn();
    Object.defineProperty(rail, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });
    Object.defineProperty(rail, 'scrollHeight', {
      configurable: true,
      value: 754,
    });
    Object.defineProperty(rail, 'clientHeight', {
      configurable: true,
      value: 720,
    });

    await user.tab();
    expect(rail).toHaveFocus();
    await user.keyboard('{End}');
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: 34,
      behavior: 'auto',
    });
    expect(rail).toHaveFocus();
  });

  it('lets every other key scroll natively (no preventDefault)', async () => {
    const user = userEvent.setup();
    render(<OnboardingProfileRail placement='side' state={CONFIRMED_STATE} />);
    const rail = screen.getByTestId('onboarding-profile-rail');
    const scrollTo = vi.fn();
    Object.defineProperty(rail, 'scrollTo', {
      configurable: true,
      value: scrollTo,
    });

    await user.type(rail, '{ArrowDown}');
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('OnboardingProfileRail accessibility', () => {
  it.each([
    ['empty', EMPTY_ONBOARDING_PROFILE_BUILDER_STATE],
    ['a confirmed artist', CONFIRMED_STATE],
  ] as const)(
    'has no accessibility violations when %s',
    async (_name, state) => {
      const { container } = render(
        <div dir='rtl' lang='ar'>
          <OnboardingProfileRail state={state} placement='inline' />
        </div>
      );
      await expectNoA11yViolations(container);
    }
  );
});
