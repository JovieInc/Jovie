import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LISTEN_COOKIE } from '@/constants/app';
import { mockActionDialMotion } from '@/tests/unit/release/ActionDial.test-helpers';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MusicServiceDial } from './MusicServiceDial';

const PROVIDERS = [
  {
    key: 'spotify' as const,
    label: 'Spotify',
    url: 'https://open.spotify.com/song',
  },
  {
    key: 'apple_music' as const,
    label: 'Apple Music',
    url: 'https://music.apple.com/song',
  },
  { key: 'deezer' as const, label: 'Deezer', url: 'https://deezer.com/song' },
];

afterEach(() => {
  document.cookie = `${LISTEN_COOKIE}=; path=/; max-age=0`;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('MusicServiceDial', () => {
  it('restores an available choice and tracks the provider actually streamed', () => {
    document.cookie = `${LISTEN_COOKIE}=apple_music; path=/`;
    const onStream = vi.fn();
    render(
      <MusicServiceDial
        providers={PROVIDERS}
        utmParams={{}}
        onStream={onStream}
      />
    );
    const action = screen.getByRole('link', {
      name: 'Listen on Apple Music',
    });
    expect(action).toHaveAttribute('href', 'https://music.apple.com/song');
    expect(screen.getByTestId('action-dial')).toHaveAttribute(
      'data-preferred',
      'true'
    );
    fireEvent.click(action);
    expect(onStream).toHaveBeenCalledWith('apple_music');
  });

  it('retains an unavailable saved service without showing a broken action', () => {
    document.cookie = `${LISTEN_COOKIE}=deezer; path=/`;
    render(
      <MusicServiceDial
        providers={PROVIDERS.slice(0, 2)}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Listen on Spotify' })
    ).toBeInTheDocument();
    expect(document.cookie).toContain(`${LISTEN_COOKIE}=deezer`);
  });

  it('drops the swipe hint when only one service exists', () => {
    render(
      <MusicServiceDial
        providers={PROVIDERS.slice(0, 1)}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Listen on Spotify' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('action-dial-selection')
    ).not.toBeInTheDocument();
  });

  it('keeps one centered action and retains the first-visit glyph without a duplicate caption', () => {
    document.cookie = `${LISTEN_COOKIE}=spotify; path=/`;
    render(
      <MusicServiceDial
        providers={PROVIDERS}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    expect(screen.getByRole('listbox')).toHaveAccessibleDescription(
      'Swipe or use the arrow keys to switch.'
    );
    expect(
      screen.queryByTestId('action-dial-selection')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('action-dial-hint')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Spotify selected, remembered'
    );
    expect(
      screen.getByRole('option', { name: 'Spotify', selected: true })
    ).toHaveAttribute('data-dial-offset', '0');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Listen on Spotify' })).toHaveClass(
      'min-h-11'
    );
  });

  it('persists a newly settled choice before the next visit', () => {
    vi.useFakeTimers();
    render(
      <MusicServiceDial
        providers={PROVIDERS}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('option', { name: 'Apple Music' }));
    act(() => vi.advanceTimersByTime(1000));
    expect(document.cookie).toContain(`${LISTEN_COOKIE}=apple_music`);
    expect(
      screen.getByRole('link', { name: 'Listen on Apple Music' })
    ).toBeInTheDocument();
  });
});

const SERVICES = [
  'spotify',
  'apple_music',
  'youtube_music',
  'amazon_music',
  'tidal',
  'deezer',
  'soundcloud',
  'pandora',
  'bandcamp',
] as const;

function services(count: number) {
  return SERVICES.slice(0, count).map(key => ({
    key,
    label: key,
    url: `https://example.com/${key}`,
  }));
}

function offsets() {
  return screen
    .getAllByRole('option')
    .map(option => Number(option.getAttribute('data-dial-offset')));
}

describe('MusicServiceDial slot wheel', () => {
  it.each([3, 5, 9])(
    'puts a neighbour above and below the first of %i services',
    count => {
      render(
        <MusicServiceDial
          providers={services(count)}
          utmParams={{}}
          onStream={vi.fn()}
        />
      );
      const first = screen.getAllByRole('option')[0];
      expect(first).toHaveAttribute('aria-selected', 'true');
      expect(first).toHaveAttribute('data-dial-offset', '0');
      expect(offsets()).toContain(-1);
      expect(offsets()).toContain(1);
    }
  );

  it.each([3, 5, 9])(
    'keeps a neighbour on both sides of the last of %i services',
    count => {
      mockActionDialMotion(true);
      render(
        <MusicServiceDial
          providers={services(count)}
          utmParams={{}}
          onStream={vi.fn()}
        />
      );
      fireEvent.keyDown(screen.getByRole('listbox'), { key: 'End' });
      expect(screen.getAllByRole('option').at(-1)).toHaveAttribute(
        'data-dial-offset',
        '0'
      );
      expect(offsets()).toContain(-1);
      expect(offsets()).toContain(1);
    }
  );

  it('lists services to a screen reader in a fixed order as the wheel turns', () => {
    render(
      <MusicServiceDial
        providers={services(5)}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    const names = () =>
      screen.getAllByRole('option').map(option => option.textContent);
    const before = names();
    expect(before).toHaveLength(5);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowUp' });
    expect(names()).toEqual(before);
  });

  it('puts the second of two services below, with nothing above', () => {
    render(
      <MusicServiceDial
        providers={services(2)}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    expect(offsets()).toEqual([0, 1]);
  });

  it('keeps the middle row the only action', () => {
    render(
      <MusicServiceDial
        providers={services(9)}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

const PANDORA_FIRST = (['pandora', 'youtube_music', 'spotify'] as const).map(
  key => ({ key, label: key, url: `https://example.com/${key}` })
);

describe('MusicServiceDial Listen action', () => {
  it('pins the full-colour logo left of a fixed Listen label', () => {
    render(
      <MusicServiceDial
        providers={PANDORA_FIRST}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    const action = screen.getByRole('link', { name: 'Listen on Pandora' });
    expect(action).toHaveTextContent(/^Listen$/);
    const logo = within(action).getByTestId('action-dial-reel-logo');
    expect(logo).toHaveClass('absolute', 'left-4');
    expect(logo.querySelector('[data-dsp-icon="pandora"]')).toHaveClass(
      'system-b-dsp-service-icon'
    );
  });

  it('draws unselected rows as one monochrome icon and name group', () => {
    render(
      <MusicServiceDial
        providers={PANDORA_FIRST}
        utmParams={{}}
        onStream={vi.fn()}
      />
    );
    const row = screen.getByRole('option', { name: 'YouTube Music' });
    expect(row).toHaveClass('justify-center');
    const mark = row.querySelector('[data-dsp-icon="youtube_music"]');
    expect(mark).not.toBeNull();
    expect(mark).not.toHaveClass('system-b-dsp-service-icon');
    expect(row.querySelectorAll('svg')).toHaveLength(1);
  });

  it('moves Pandora to YouTube Music and follows the settled slot', () => {
    mockActionDialMotion(true);
    const onStream = vi.fn();
    render(
      <MusicServiceDial
        providers={PANDORA_FIRST}
        utmParams={{}}
        onStream={onStream}
      />
    );
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    const action = screen.getByRole('link', {
      name: 'Listen on YouTube Music',
    });
    expect(action).toHaveAttribute('href', 'https://example.com/youtube_music');
    expect(action).toHaveTextContent(/^Listen$/);
    expect(
      within(action).getByTestId('action-dial-icon-youtube_music')
    ).toHaveStyle({ opacity: '1' });
    fireEvent.click(action);
    expect(onStream).toHaveBeenCalledWith('youtube_music');
  });
});

describe('MusicServiceDial states', () => {
  it('renders nothing when the release has no streaming service', async () => {
    const { container } = render(
      <MusicServiceDial providers={[]} utmParams={{}} onStream={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
    await expectNoA11yViolations(container);
  });

  it('offers every service in caller order with an axe-clean dial', async () => {
    const many = [
      ...PROVIDERS,
      { key: 'tidal' as const, label: 'Tidal', url: 'https://tidal.com/t' },
      {
        key: 'soundcloud' as const,
        label: 'SoundCloud',
        url: 'https://soundcloud.com/t',
      },
    ];
    const { container } = render(
      <MusicServiceDial providers={many} utmParams={{}} onStream={vi.fn()} />
    );
    expect(
      screen.getAllByRole('option').map(option => option.textContent)
    ).toEqual(['Spotify', 'Apple Music', 'Deezer', 'Tidal', 'SoundCloud']);
    await expectNoA11yViolations(container);
  });

  it('still streams and remembers by cookie when local storage throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const onStream = vi.fn();
    const { container } = render(
      <MusicServiceDial
        providers={PROVIDERS}
        utmParams={{}}
        onStream={onStream}
      />
    );
    fireEvent.click(screen.getByRole('link', { name: 'Listen on Spotify' }));
    expect(onStream).toHaveBeenCalledWith('spotify');
    expect(document.cookie).toContain(`${LISTEN_COOKIE}=spotify`);
    await expectNoA11yViolations(container);
  });

  it('keeps the dial axe-clean inside a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <MusicServiceDial
          providers={PROVIDERS}
          utmParams={{}}
          onStream={vi.fn()}
        />
      </div>
    );
    expect(
      screen.getByRole('listbox', { name: 'Choose a streaming service' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
