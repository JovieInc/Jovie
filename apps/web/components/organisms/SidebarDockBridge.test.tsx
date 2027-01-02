import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import * as navigation from 'next/navigation';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserButtonProps } from '@/components/organisms/user-button/types';
import { APP_ROUTES } from '@/constants/routes';
import {
  installDesktopUpdateBridge,
  uninstallDesktopUpdateBridge,
} from '@/lib/desktop/desktop-updates.test-utils';
import { WHATS_NEW_PATH } from '@/lib/whats-new';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { OPresenceProvider } from './o-presence/OPresenceProvider';
import { PageComposerHost } from './o-presence/PageComposerHost';
import { SidebarDockBridge } from './SidebarDockBridge';

// The app build aliases next/dynamic to this loader, which suspends. Outside a
// build it is the Pages Router loader, which never does.
vi.mock('next/dynamic', async () => {
  const appDynamic = await import('next/dist/shared/lib/app-dynamic');
  const loader = appDynamic.default as unknown as { default?: unknown };
  return { default: loader.default ?? loader };
});

const mocks = vi.hoisted(() => ({
  stop: vi.fn(),
  toggleTrack: vi.fn(async () => {}),
  track: {
    activeTrackId: null as string | null,
    trackTitle: null as string | null,
    artistName: 'Tim White',
    artworkUrl: null as string | null,
    userStartSeq: 0,
    isPlaying: true,
  },
}));
vi.mock('@/components/organisms/user-button', () => ({
  UserButton: ({ canSwitchWorkspaces }: UserButtonProps) => (
    <button type='button' data-can-switch-workspaces={canSwitchWorkspaces}>
      Open user menu
    </button>
  ),
}));

vi.mock('./release-sidebar/useTrackAudioSnapshot', () => ({
  selectNowPlaying: () => ({}),
  useTrackAudioSnapshot: () => mocks.track,
  useTrackAudioActions: () => ({
    stop: mocks.stop,
    toggleTrack: mocks.toggleTrack,
  }),
}));
const expandPlayer = vi.hoisted(() => vi.fn());
vi.mock('./audio-chrome-state', () => ({
  useAudioChromeSnapshot: () => ({
    activeTrackId: null,
    fullPlayerVisible: false,
  }),
  useMediaCanvasTransport: () => null,
  requestFullAudioPlayer: expandPlayer,
  subscribeAudioChromePreChange: () => () => {},
}));
vi.mock('@/lib/desktop/electron-bridge', () => ({
  isElectronRuntime: () => false,
}));
vi.mock('@/lib/service-worker/control', () => ({
  isSwEnabled: () => false,
  unregisterServiceWorker: async () => {},
  registerServiceWorker: vi.fn(),
}));

const entry = {
  id: '2026-10-15',
  title: 'Your latest releases',
  date: '2026-10-15',
  summary: '',
  url: '/changelog',
  highlights: [],
  dogfood: [],
};
const fetchFeed = vi.fn(async () =>
  Response.json({ version: 1, changelogUrl: '/changelog', entries: [entry] })
);
// The O is also a link; the release card's link is the one that is not it.
const releaseLink = { name: /^(?!Open Chat$)/ };
const props = {
  userId: 'one',
  collapsed: false,
  fetchImpl: fetchFeed,
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  uninstallDesktopUpdateBridge();
  mocks.track.activeTrackId = null;
  mocks.track.trackTitle = null;
});

// Runs first: the update control's chunk loads once per file, and only its
// first load can hide the page.
it('keeps the open page visible while a late desktop update loads', async () => {
  const { emit } = installDesktopUpdateBridge({ state: 'not-available' });
  render(
    <Suspense fallback={<p>Loading workspace</p>}>
      <SidebarDockBridge {...props} />
      <button type='button'>Open page</button>
    </Suspense>
  );
  await screen.findByRole('link', releaseLink);
  act(() =>
    emit({
      state: 'available',
      version: '2',
      releaseDate: null,
      notesUrl: '/changelog',
    })
  );
  expect(screen.getByText('Open page')).toBeVisible();
  expect(screen.queryByText('Loading workspace')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Download update' })).toBeNull();
  expect(
    await screen.findByRole('button', { name: 'Download update' })
  ).toBeVisible();
  expect(screen.getByText('Open page')).toBeVisible();
});

it.each([true, false])(
  'mounts one footer account with workspace access in either rail (Pen: %s)',
  penRail => {
    render(
      <SidebarDockBridge {...props} penRail={penRail} canSwitchWorkspaces />
    );
    const account = screen.getByRole('button', { name: 'Open user menu' });
    expect(account).toHaveAttribute('data-can-switch-workspaces', 'true');
    if (penRail) {
      expect(
        document.querySelector('[data-sidebar-footer-row]')
      ).not.toBeNull();
    } else {
      expect(
        screen.getByRole('button', { name: 'Open Composer' })
      ).toBeVisible();
    }
  }
);

it('queues the newest release behind the updater while preserving audio actions', async () => {
  const { bridge, emit } = installDesktopUpdateBridge({
    state: 'available',
    version: '2',
    releaseDate: null,
    notesUrl: '/changelog',
  });
  mocks.track.activeTrackId = 'track';
  mocks.track.trackTitle = 'Never Say A Word';
  render(<SidebarDockBridge {...props} />);
  await waitFor(() => expect(fetchFeed).toHaveBeenCalledOnce());
  expect(screen.queryByRole('link', releaseLink)).toBeNull();
  expect(fetchFeed).toHaveBeenCalledWith(
    WHATS_NEW_PATH,
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  expect(
    await screen.findByRole('button', { name: 'Download update' })
  ).toBeVisible();
  expect(bridge.download).not.toHaveBeenCalled();
  // The O is the transport: one press toggles, and no dock card shows audio.
  expect(document.querySelector('[data-dock-card="now-playing"]')).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: 'Pause Never Say A Word' })
  );
  expect(mocks.toggleTrack).toHaveBeenCalledWith({
    id: 'track',
    title: 'Never Say A Word',
  });
  fireEvent.click(screen.getByRole('button', { name: /Show Player/ }));
  expect(expandPlayer).toHaveBeenCalledOnce();
  act(() => emit({ state: 'not-available' }));
  expect(await screen.findByRole('link', releaseLink)).toHaveAttribute(
    'href',
    '/changelog'
  );
  expect(screen.queryByRole('button', { name: 'Download update' })).toBeNull();
});

it.each([null, { version: 2 }])(
  'silently omits malformed or empty feeds: %j',
  async value => {
    const fetchImpl = vi.fn(async () => Response.json(value));
    render(<SidebarDockBridge {...props} fetchImpl={fetchImpl} />);
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    expect(screen.queryByRole('link', releaseLink)).toBeNull();
  }
);

it('aborts an outstanding feed load on unmount and handles offline', async () => {
  const fetchImpl = vi.fn<typeof fetch>(async () => {
    throw new Error('offline');
  });
  const { unmount } = render(
    <SidebarDockBridge {...props} fetchImpl={fetchImpl} />
  );
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
  const signal = (fetchImpl.mock.calls[0]?.[1] as RequestInit).signal;
  unmount();
  expect(signal?.aborted).toBe(true);
});

function installEvent() {
  const event = new Event('beforeinstallprompt');
  Object.assign(event, {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  return event;
}

describe('Mac web prompt in the creator sidebar', () => {
  const open = { name: 'Open in desktop app' };
  const creator = {
    ...props,
    penRail: true,
    fetchImpl: async () => Response.json(null),
  };

  beforeEach(() => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Safari/605.1.15'
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ available: true }))
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('tracks creator routes but not settings, other workspaces, or hidden rails', async () => {
    const path = vi
      .spyOn(navigation, 'usePathname')
      .mockReturnValue(APP_ROUTES.CHATS);
    const { rerender } = render(<SidebarDockBridge {...creator} />);
    expect(await screen.findByRole('link', open)).toHaveAttribute(
      'href',
      expect.stringContaining('://auth-return?route=%2Fapp%2Fchats')
    );
    for (const override of [
      { collapsed: true },
      { penRail: false },
      { variant: 'ov' as const },
      { userId: '' },
      { showEditorial: false },
    ]) {
      rerender(<SidebarDockBridge {...creator} {...override} />);
      expect(screen.queryByRole('link', open)).toBeNull();
    }
    path.mockReturnValue(APP_ROUTES.SETTINGS);
    rerender(<SidebarDockBridge {...creator} />);
    expect(screen.queryByRole('link', open)).toBeNull();
    path.mockReturnValue(APP_ROUTES.LIBRARY);
    rerender(<SidebarDockBridge {...creator} />);
    expect(await screen.findByRole('link', open)).toHaveAttribute(
      'href',
      expect.stringContaining('://auth-return?route=%2Fapp%2Flibrary')
    );
    expect(fetch).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss desktop app prompt' })
    );
    path.mockReturnValue(APP_ROUTES.CHATS);
    rerender(<SidebarDockBridge {...creator} />);
    expect(screen.queryByRole('link', open)).toBeNull();
    expect(localStorage.getItem('jv_pwa_dismissed')).toBeNull();
  });
});

describe('PWA install within the shared dock', () => {
  it('persists dismissal through the existing PWA store across remounts', async () => {
    const first = render(<SidebarDockBridge {...props} />);
    await screen.findByRole('link', releaseLink);
    act(() => {
      window.dispatchEvent(installEvent());
    });
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Dismiss what's new" }));
    await screen.findByRole('button', { name: 'Install' });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss install' }));
    expect(localStorage.getItem('jv_pwa_dismissed')).toBeTruthy();
    first.unmount();
    render(<SidebarDockBridge {...props} />);
    act(() => {
      window.dispatchEvent(installEvent());
    });
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
  });

  it('invokes the browser install prompt and removes the installed card', async () => {
    render(<SidebarDockBridge {...props} />);
    await screen.findByRole('link', releaseLink);
    const event = installEvent();
    act(() => {
      window.dispatchEvent(event);
    });
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Dismiss what's new" }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
    );
    expect(
      (event as Event & { prompt: () => void }).prompt
    ).toHaveBeenCalledOnce();
  });
});

it('suppresses a what-is-new entry whose action the user already completed', async () => {
  const claimEntry = {
    ...entry,
    id: '2026-10-16',
    title: 'Choose your Jovie link',
  };
  const fetchImpl = vi.fn(async () =>
    Response.json({
      version: 1,
      changelogUrl: '/changelog',
      entries: [claimEntry],
    })
  );
  const { unmount } = render(
    <SidebarDockBridge
      {...props}
      fetchImpl={fetchImpl}
      userState={{ hasClaimedHandle: false }}
    />
  );
  expect(await screen.findByRole('link', releaseLink)).toBeInTheDocument();
  unmount();

  render(
    <SidebarDockBridge
      {...props}
      fetchImpl={fetchImpl}
      userState={{ hasClaimedHandle: true }}
    />
  );
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(screen.queryByRole('link', releaseLink)).toBeNull();
});

describe('SidebarDockBridge accessibility', () => {
  const feedWith = (title: string) =>
    vi.fn(async () =>
      Response.json({
        version: 1,
        changelogUrl: '/changelog',
        entries: [{ ...entry, title }],
      })
    );

  it.each([
    ['latest release', 'Your latest releases'],
    [
      'long release title',
      'Release planning for extraordinarily long album titles, deluxe anniversary remastered editions and every territory',
    ],
  ])('has no axe violations with the %s card', async (_label, title) => {
    const { container } = render(
      <SidebarDockBridge {...props} fetchImpl={feedWith(title)} />
    );
    expect(await screen.findByRole('link', releaseLink)).toHaveAttribute(
      'href',
      '/changelog'
    );
    await expectNoA11yViolations(container);
  });

  it('has no axe violations in a right-to-left rail', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <SidebarDockBridge {...props} fetchImpl={feedWith('أحدث إصداراتك')} />
      </div>
    );
    expect(await screen.findByRole('link', releaseLink)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it.each([
    ['empty feed', async () => Response.json({ version: 1, entries: [] })],
    ['failed feed', async () => new Response(null, { status: 503 })],
  ])('has no axe violations with an %s', async (_label, impl) => {
    const fetchImpl = vi.fn(impl);
    const { container } = render(
      <SidebarDockBridge {...props} fetchImpl={fetchImpl} />
    );
    await waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    expect(screen.queryByRole('link', releaseLink)).toBeNull();
    await expectNoA11yViolations(container);
  });
});

it('still renders the footer account when penRail serves the operator shell', () => {
  render(
    <SidebarDockBridge {...props} penRail variant='ov' canSwitchWorkspaces />
  );
  expect(screen.getByRole('button', { name: 'Open user menu' })).toBeVisible();
});

it('keeps Settings out of the editorial feed even during an actionable update', () => {
  installDesktopUpdateBridge({ state: 'ready', version: '26.9.15' });
  const { container } = render(
    <SidebarDockBridge {...props} penRail showEditorial={false} />
  );
  expect(fetchFeed).not.toHaveBeenCalled();
  expect(container.querySelector('[data-sidebar-dock]')).toBeNull();
});

it('keeps existing release eligibility when painting the Pen action', async () => {
  const { rerender } = render(<SidebarDockBridge {...props} penRail />);
  expect(
    await screen.findByRole('link', {
      name: /Read update: Your latest releases/,
    })
  ).toHaveAttribute('href', '/changelog');
  rerender(<SidebarDockBridge {...props} penRail collapsed />);
  expect(screen.queryByRole('link', { name: /Read update/ })).toBeNull();
});

it('offers the O as the floating composer control and opens it on tap', async () => {
  render(<SidebarDockBridge {...props} />);
  const button = screen.getByRole('button', { name: 'Open Composer' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button, { detail: 1 });
  expect(
    screen.getByRole('button', { name: 'Close Composer' })
  ).toHaveAttribute('aria-expanded', 'true');
});

it('keeps the O as the chat link in Ovie, where chat cannot take a sent message yet', () => {
  render(<SidebarDockBridge {...props} oHref={APP_ROUTES.ADMIN_CHAT} />);
  expect(screen.queryByRole('button', { name: 'Open Composer' })).toBeNull();
});

it('never flips the O on auto-advance: a new track with the same user start stays at rest', async () => {
  mocks.track.activeTrackId = 'one';
  mocks.track.trackTitle = 'Never Say A Word';
  mocks.track.artworkUrl = 'https://cdn.example.com/one.jpg';
  mocks.track.userStartSeq = 1;
  const { rerender } = render(<SidebarDockBridge {...props} />);
  const flip = () => document.querySelector('[data-sidebar-o-flip]');
  await screen.findByRole('button', { name: 'Pause Never Say A Word' });
  mocks.track.activeTrackId = 'two';
  mocks.track.trackTitle = 'Next Song';
  mocks.track.artworkUrl = 'https://cdn.example.com/two.jpg';
  rerender(<SidebarDockBridge {...props} />);
  await screen.findByRole('button', { name: 'Pause Next Song' });
  expect(flip()?.getAttribute('data-sidebar-o-flip') ?? 'rest').toBe('rest');
  expect(document.querySelector('.sidebar-o-flip-art')).toBeNull();
  mocks.track.artworkUrl = null;
  mocks.track.userStartSeq = 0;
});

describe('SidebarDockBridge with a page composer on the route', () => {
  it('hands the O to the page composer and keeps only the focus ring in the sidebar', () => {
    render(
      <OPresenceProvider>
        <SidebarDockBridge {...props} />
        <PageComposerHost>
          <span />
        </PageComposerHost>
      </OPresenceProvider>
    );
    expect(
      screen.getByRole('button', { name: 'Focus Composer' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Composer' })).toBeNull();
  });
});
