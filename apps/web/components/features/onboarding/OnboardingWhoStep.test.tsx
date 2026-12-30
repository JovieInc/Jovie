import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  OnboardingWhoStep,
  WHO_STEP_SCRATCH_LABEL,
  WHO_STEP_SLOW_AFTER_MS,
} from './OnboardingWhoStep';

const trackSetupOnce = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/signup-funnel-client', async original => ({
  ...(await original<typeof import('@/lib/analytics/signup-funnel-client')>()),
  trackSetupOnce,
}));
const search = vi.hoisted(() => ({
  error: null as string | null,
  query: '',
  loading: false,
  results: [] as SpotifyArtistResult[],
  search: vi.fn(),
  searchImmediate: vi.fn(),
  clear: vi.fn(),
}));

vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: search.results,
    state: search.loading
      ? 'loading'
      : search.error
        ? 'error'
        : search.results.length > 0
          ? 'success'
          : 'empty',
    error: search.error,
    search: search.search,
    searchImmediate: search.searchImmediate,
    clear: search.clear,
    query: search.query,
    isPending: false,
  }),
}));

function artist(
  id: string,
  name: string,
  extra: Partial<SpotifyArtistResult> = {}
): SpotifyArtistResult {
  return {
    id,
    name,
    url: `https://open.spotify.com/artist/${id}`,
    popularity: 10,
    ...extra,
  };
}

const IVO = artist('4Z8W4fKeB5YxbusRsdQVPb', 'Ivo Lindqvist', {
  followers: 12_400,
});
const IVO_TWO = artist('1vCWHaC5f2uS3yhpwWbIA6', 'Ivo Lindqvist', {
  followers: 310,
  isClaimed: true,
});

function renderStep(
  props: Partial<Parameters<typeof OnboardingWhoStep>[0]> = {}
) {
  const onSelectArtist = vi.fn();
  const onStartFromScratch = vi.fn();
  const onSubmitLink = vi.fn();
  const view = render(
    <OnboardingWhoStep
      onSelectArtist={onSelectArtist}
      onStartFromScratch={onStartFromScratch}
      onSubmitLink={onSubmitLink}
      {...props}
    />
  );
  return { ...view, onSelectArtist, onStartFromScratch, onSubmitLink };
}

describe('OnboardingWhoStep', () => {
  beforeEach(() => {
    search.error = null;
    search.query = '';
    search.loading = false;
    search.results = [];
    vi.clearAllMocks();
  });

  it.each(['Björk', 'Ivo Lindqvist', 'Earth, Wind & Fire'])(
    'searches for %s from the homepage',
    name => {
      history.replaceState(
        null,
        '',
        '/start?' + new URLSearchParams({ artist_name: name })
      );
      try {
        renderStep();
        expect(screen.getByRole('combobox')).toHaveValue(name);
        expect(search.search).toHaveBeenCalledWith(name);
      } finally {
        history.replaceState(null, '', '/');
      }
    }
  );

  it('asks the question as the headline and Return picks the first match', async () => {
    const user = userEvent.setup();
    search.query = 'Ivo Lindqvist';
    search.results = [IVO, IVO_TWO];
    const { container, onSelectArtist } = renderStep({
      initialQuery: 'Ivo Lindqvist',
    });

    const input = screen.getByRole('combobox', { name: 'Who are you?' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Who are you?' })
    ).toBeInTheDocument();
    expect(input).toHaveValue('Ivo Lindqvist');
    expect(input).toHaveAttribute('dir', 'auto');
    const rows = screen.getAllByRole('option');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveAttribute('aria-selected', 'true');
    expect(rows[0]).toHaveTextContent('12.4K followers');
    // Same name twice: the claimed one says so instead of hiding.
    expect(rows[1]).toHaveTextContent('Already on Jovie');

    await user.click(input);
    await user.keyboard('{Enter}');
    expect(onSelectArtist).toHaveBeenCalledTimes(1);
    expect(onSelectArtist.mock.calls[0][0]).toMatchObject({
      id: IVO.id,
      name: 'Ivo Lindqvist',
    });
    await expectNoA11yViolations(container);
  });

  it('moves the highlighted match with the arrow keys', async () => {
    const user = userEvent.setup();
    search.query = 'Ivo Lindqvist';
    search.results = [IVO, IVO_TWO];
    const { onSelectArtist } = renderStep({ initialQuery: 'Ivo Lindqvist' });
    const input = screen.getByRole('combobox', { name: 'Who are you?' });
    await user.click(input);
    await user.keyboard('{ArrowDown}');
    const rows = screen.getAllByRole('option');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', rows[1].id);
    await user.keyboard('{Enter}');
    expect(onSelectArtist.mock.calls[0][0]).toMatchObject({ id: IVO_TWO.id });
  });

  it('never picks while a send is in flight', async () => {
    const user = userEvent.setup();
    search.query = 'Ivo Lindqvist';
    search.results = [IVO];
    const { onSelectArtist } = renderStep({
      initialQuery: 'Ivo Lindqvist',
      disabled: true,
    });
    await user.click(screen.getByRole('combobox', { name: 'Who are you?' }));
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('option'));
    expect(onSelectArtist).not.toHaveBeenCalled();
  });

  it('takes focus on arrival and keeps typed text and focus through a rerender', async () => {
    const user = userEvent.setup();
    const { rerender } = renderStep();
    const input = screen.getByRole('combobox', { name: 'Who are you?' });
    expect(input).toHaveFocus();
    await user.type(input, 'Ivo');
    await user.keyboard('{Escape}');
    rerender(
      <OnboardingWhoStep
        disabled
        onSelectArtist={vi.fn()}
        onStartFromScratch={vi.fn()}
        onSubmitLink={vi.fn()}
      />
    );
    expect(input).toHaveValue('Ivo');
    expect(input).toHaveFocus();
  });

  it('lets Return start the typed page without selecting a near miss', async () => {
    search.query = 'Nora Vale';
    search.results = [artist('wrong', 'Nora Vane')];
    const { onStartFromScratch, onSelectArtist } = renderStep({
      initialQuery: search.query,
    });
    expect(
      screen.getByRole('button', { name: /Nora Vale.*new here/i })
    ).toBeVisible();
    await userEvent.keyboard('{Enter}');
    expect(onStartFromScratch).toHaveBeenCalledExactlyOnceWith('Nora Vale');
    expect(onSelectArtist).not.toHaveBeenCalled();
  });

  it('says when nobody matches and keeps the way out', async () => {
    const user = userEvent.setup();
    search.query = 'zzqx';
    const { onStartFromScratch } = renderStep({ initialQuery: 'zzqx' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'No one by that name on Spotify.'
    );
    expect(screen.queryByRole('option')).toBeNull();
    await user.click(
      screen.getByRole('button', { name: WHO_STEP_SCRATCH_LABEL })
    );
    expect(onStartFromScratch).toHaveBeenCalledTimes(1);
  });

  it('drops popularity-ranked strangers that do not match the name', () => {
    search.query = 'Ivo Lindqvist';
    search.results = [artist('0OdUWJ0sBjDrqHygGUXeCF', 'Band of Horses')];
    renderStep({ initialQuery: 'Ivo Lindqvist' });
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'No one by that name on Spotify.'
    );
  });

  it.each(['no_match', 'not_listed', 'lookup_failed', 'lookup_slow'])(
    'reports %s only on starting a page',
    reason => {
      vi.useFakeTimers();
      try {
        search.query = 'Ivo';
        search.loading = reason === 'lookup_slow';
        if (reason === 'lookup_failed')
          search.error = 'Service temporarily unavailable';
        if (reason === 'not_listed') search.results = [IVO];
        renderStep({ initialQuery: 'Ivo' });
        act(() => {
          vi.advanceTimersByTime(WHO_STEP_SLOW_AFTER_MS);
        });
        expect(trackSetupOnce).not.toHaveBeenCalled();
        act(() => screen.getByTestId('onboarding-who-scratch').click());
        expect(trackSetupOnce).toHaveBeenCalledWith({
          step: 'onboarding_started',
          reason,
        });
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('says Spotify is down and offers a retry', async () => {
    const user = userEvent.setup();
    search.query = 'Ivo';
    search.error = 'Service temporarily unavailable';
    renderStep({ initialQuery: 'Ivo' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Spotify search is having trouble'
    );
    await user.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(screen.getByRole('combobox')).toHaveValue('Ivo');
    expect(search.searchImmediate).toHaveBeenCalledWith('Ivo');
    expect(
      screen.getByRole('button', { name: WHO_STEP_SCRATCH_LABEL })
    ).toBeEnabled();
  });

  it('tells a slow search apart from a normal one', () => {
    vi.useFakeTimers();
    try {
      search.query = 'Ivo';
      search.loading = true;
      renderStep({ initialQuery: 'Ivo' });
      const status = screen.getByRole('status');
      expect(status).toHaveTextContent('Searching Spotify.');
      act(() => {
        vi.advanceTimersByTime(WHO_STEP_SLOW_AFTER_MS);
      });
      expect(status).toHaveTextContent('Still looking on Spotify.');
      expect(screen.getByTestId('onboarding-who-step')).toHaveAttribute(
        'data-search-state',
        'slow'
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a very long name inside the field at a smaller size', () => {
    const long = 'The Extraordinarily Long Named Orchestra';
    search.query = long;
    renderStep({ initialQuery: long });
    const input = screen.getByRole('combobox', { name: 'Who are you?' });
    expect(input.closest('.system-b-onboarding-who-input')).toHaveClass(
      'text-base'
    );
    expect(input).toHaveAttribute('maxLength', '120');
  });

  it('renders right-to-left names in their own direction', () => {
    search.query = 'فيروز';
    search.results = [artist('6NLCrvXmf6RbVFcGObWEqj', 'فيروز')];
    renderStep({ initialQuery: 'فيروز' });
    expect(screen.getByText('فيروز')).toHaveAttribute('dir', 'auto');
  });

  it('keeps a link pasted before hydration and submits it with Continue', async () => {
    const user = userEvent.setup();
    const onSubmitLink = vi.fn();
    const step = (
      <OnboardingWhoStep
        onSelectArtist={vi.fn()}
        onStartFromScratch={vi.fn()}
        onSubmitLink={onSubmitLink}
      />
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(step);
    document.body.append(container);
    const input = container.querySelector('input');
    if (!input) throw new Error('Missing server-rendered artist field');
    input.value = IVO.url;

    render(step, { container, hydrate: true });

    expect(screen.getByRole('combobox')).toHaveValue(IVO.url);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onSubmitLink).toHaveBeenCalledExactlyOnceWith(IVO.url);
    expect(search.search).not.toHaveBeenCalled();
  });

  it('takes a pasted Spotify artist link on Return without searching it', async () => {
    const user = userEvent.setup();
    const link =
      'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb?si=abc';
    const { onSubmitLink, onSelectArtist } = renderStep();
    const input = screen.getByRole('combobox', { name: 'Who are you?' });
    await user.click(input);
    await user.paste(link);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Spotify link ready. Return uses it.'
    );
    expect(search.search).not.toHaveBeenCalledWith(
      expect.stringContaining('spotify')
    );
    await user.keyboard('{Enter}');
    expect(onSubmitLink).toHaveBeenCalledExactlyOnceWith(link);
    expect(onSelectArtist).not.toHaveBeenCalled();
  });
});
