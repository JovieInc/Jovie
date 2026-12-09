import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpotifyArtistResult } from '@/lib/queries';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingDspStep } from './OnboardingDspStep';

const mocks = vi.hoisted(() => {
  const hook = {
    results: [] as SpotifyArtistResult[],
    state: 'idle' as 'idle' | 'loading' | 'empty' | 'error' | 'success',
    error: null as string | null,
  };
  return {
    hook,
    search: vi.fn(),
    clear: vi.fn(),
    handleArtistSelect: vi.fn(),
  };
});

vi.mock('@/lib/queries', () => ({
  useArtistSearchQuery: () => ({
    results: mocks.hook.results,
    state: mocks.hook.state,
    error: mocks.hook.error,
    search: mocks.search,
    clear: mocks.clear,
  }),
}));

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, unoptimized, ...rest } = props;
    return <img alt='' {...rest} />;
  },
}));

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/releases-empty-state/hooks/useSpotifyConnect',
  () => ({
    useSpotifyConnect: () => ({
      connectFromUrl: vi.fn(),
      extractSpotifyArtistId: vi.fn(() => null),
      handleArtistSelect: mocks.handleArtistSelect,
    }),
  })
);

vi.mock('@/lib/env-client', () => ({
  env: { IS_E2E: false },
}));

const ARTISTS: SpotifyArtistResult[] = [
  {
    id: 'claimed-artist',
    name: 'Nova Crown',
    popularity: 80,
    url: 'https://open.spotify.com/artist/claimed-artist',
  },
  {
    id: 'open-artist',
    name: 'Velvet Route',
    followers: 12_345,
    popularity: 60,
    url: 'https://open.spotify.com/artist/open-artist',
  },
];

function renderStep() {
  return render(
    <OnboardingDspStep
      isTransitioning={false}
      onConnected={vi.fn()}
      onSkip={vi.fn()}
      title='Connect your music'
    />
  );
}

const searchField = () =>
  screen.getByLabelText('Search For Your Artist Or Paste A Spotify Link');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.hook.results = [];
  mocks.hook.state = 'idle';
  mocks.hook.error = null;
});

afterEach(() => {
  cleanup();
});

describe('OnboardingDspStep certificate', () => {
  it('renders the idle step axe-clean', async () => {
    const { container } = renderStep();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Connect your music' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('announces a failed search instead of failing silently', async () => {
    mocks.hook.state = 'error';
    mocks.hook.error = 'Search is unavailable right now.';
    const { container } = renderStep();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Search is unavailable right now.'
    );
    expect(searchField()).toHaveAttribute('aria-invalid', 'true');
    await expectNoA11yViolations(container);
  });

  it('renders a loading search and selectable results axe-clean', async () => {
    mocks.hook.state = 'loading';
    const { container, rerender } = renderStep();
    await userEvent.type(searchField(), 'Nova');
    await expectNoA11yViolations(container);

    mocks.hook.state = 'success';
    mocks.hook.results = ARTISTS;
    rerender(
      <OnboardingDspStep
        isTransitioning={false}
        onConnected={vi.fn()}
        onSkip={vi.fn()}
        title='Connect your music'
      />
    );
    expect(screen.getByText('Nova Crown')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps typed input and focus across a parent re-render and blur', async () => {
    const user = userEvent.setup();
    const { rerender } = renderStep();

    await user.type(searchField(), 'Nova Crown');
    expect(searchField()).toHaveValue('Nova Crown');
    expect(searchField()).toHaveFocus();

    rerender(
      <OnboardingDspStep
        isTransitioning={false}
        onConnected={vi.fn()}
        onSkip={vi.fn()}
        title='Connect your music'
      />
    );

    expect(searchField()).toHaveValue('Nova Crown');
    expect(searchField()).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(searchField()).toHaveValue('Nova Crown');
  });

  it('selects a result with the keyboard and reports the artist', async () => {
    const user = userEvent.setup();
    mocks.hook.state = 'success';
    mocks.hook.results = ARTISTS;
    renderStep();

    await user.type(searchField(), 'Nova');
    await user.tab();
    const row = screen.getByRole('button', { name: /Nova Crown/i });
    expect(row).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(mocks.handleArtistSelect).toHaveBeenCalledWith({
      id: ARTISTS[0].id,
      name: ARTISTS[0].name,
      url: ARTISTS[0].url,
    });
  });
});
