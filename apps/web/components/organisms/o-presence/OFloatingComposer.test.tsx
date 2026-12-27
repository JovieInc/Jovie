import { TooltipProvider } from '@jovie/ui';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { resetAudioChromeSnapshot } from '../audio-chrome-state';
import { resetGestureBudget } from './floating-composer';
import { OPresenceProvider } from './OPresenceProvider';
import {
  playTrack,
  resetPlayback,
  setPlayback,
} from './o-presence.test-harness';
import { PageComposerHost } from './PageComposerHost';

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () =>
  import('./o-presence.test-harness').then(mod => ({
    ...mod.playerModule(),
    resumePlaybackAfterInterruption: vi.fn(),
  }))
);
const nav = vi.hoisted(() => ({ pathname: '/app/library', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: nav.push, prefetch: vi.fn() }),
}));
vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  isElectronRuntime: () => false,
}));
vi.mock('@/lib/service-worker/control', () => ({
  isSwEnabled: () => false,
  unregisterServiceWorker: async () => {},
  registerServiceWorker: vi.fn(),
}));

const { SidebarDockBridge } = await import('../SidebarDockBridge');
// Warm the lazily loaded chat input so the first open is not a cold import.
await import('./OFloatingComposer');

const noFeed = vi.fn(async () => Response.json(null));

/** Stands in for a chat page: its own composer textbox. */
function PageComposerStub() {
  return (
    <PageComposerHost>
      <textarea aria-label='Page composer' data-page-composer='' />
    </PageComposerHost>
  );
}

function Shell({ oHref }: { readonly oHref?: string }) {
  return (
    <TooltipProvider>
      <OPresenceProvider>
        <SidebarDockBridge
          userId='one'
          collapsed={false}
          fetchImpl={noFeed}
          {...(oHref ? { oHref } : {})}
        />
        {/^\/app\/(chat(\/|$)|ov(\/chat)?\/?$)/.test(nav.pathname) ? (
          <PageComposerStub />
        ) : null}
      </OPresenceProvider>
    </TooltipProvider>
  );
}

const oButton = () =>
  document.querySelector<HTMLElement>('[data-sidebar-o-button]');
const composerBox = () => screen.queryByRole('textbox', { name: /message/i });
const allTextboxes = () => screen.queryAllByRole('textbox');
const plate = () => document.querySelector('[data-o-floating-composer]');

async function openComposer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Open Composer' }));
  // The chat input loads on first open, so allow for the cold import.
  await waitFor(() => expect(plate()).not.toBeNull(), { timeout: 8000 });
  return plate() as HTMLElement;
}

beforeEach(() => {
  resetGestureBudget();
  resetPlayback();
  resetAudioChromeSnapshot();
  localStorage.clear();
  nav.pathname = '/app/library';
  nav.push.mockClear();
});

describe('floating composer (S4)', () => {
  it('is closed until the O is tapped on library', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const o = screen.getByRole('button', { name: 'Open Composer' });
    expect(o).toHaveAttribute('aria-expanded', 'false');
    expect(plate()).toBeNull();
    expect(allTextboxes()).toHaveLength(0);

    await openComposer(user);
    expect(
      screen.getByRole('button', { name: 'Close Composer' })
    ).toHaveAttribute('aria-expanded', 'true');
    expect(allTextboxes()).toHaveLength(1);
    expect(screen.queryByText('Update Card')).toBeNull();
  });

  it('moves focus into the composer on open and back to the O on Escape', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    const textarea = box.querySelector('textarea') as HTMLTextAreaElement;
    await waitFor(() => expect(textarea).toHaveFocus());

    await user.keyboard('{Escape}');
    await waitFor(() => expect(plate()).toBeNull());
    expect(oButton()).toHaveFocus();
    expect(allTextboxes()).toHaveLength(0);
  });

  it('closes when the O is tapped again, keeping the draft for the next open', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    await user.type(
      box.querySelector('textarea') as HTMLTextAreaElement,
      'a half thought'
    );
    await user.click(screen.getByRole('button', { name: 'Close Composer' }));
    await waitFor(() => expect(plate()).toBeNull());

    const reopened = await openComposer(user);
    expect(reopened.querySelector('textarea')).toHaveValue('a half thought');
  });

  it('sends by navigating to the main chat page; it never renders a transcript', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    await user.type(
      box.querySelector('textarea') as HTMLTextAreaElement,
      'plan my week{Enter}'
    );
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith('/app/chat?q=plan%20my%20week');
    await waitFor(() => expect(plate()).toBeNull());
    // Nothing but the input ever rendered: no log, no message list.
    expect(screen.queryByRole('log')).toBeNull();
    expect(screen.queryByText('plan my week')).toBeNull();
  });

  it('keeps the O as the chat link in Ovie, so no message is sent where chat cannot start it', () => {
    nav.pathname = '/app/ov/ops';
    render(<Shell oHref='/app/ov/chat' />);
    expect(screen.queryByRole('button', { name: 'Open Composer' })).toBeNull();
  });

  it('never renders a transcript surface in its markup', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    expect(box.querySelector('[role="log"], [data-message-list]')).toBeNull();
    expect(box.querySelectorAll('textarea')).toHaveLength(1);
  });
});

describe('accessibility', () => {
  it('has no axe violations while open', async () => {
    const user = userEvent.setup();
    const view = render(<Shell />);
    await openComposer(user);
    await expectNoA11yViolations(view.container);
  });
});

describe('never two composers at once', () => {
  it.each(['/app/ov', '/app/ov/chat', '/app/chat', '/app/chat/abc'])(
    '%s: the O does not open a second composer',
    pathname => {
      nav.pathname = pathname;
      render(<Shell />);
      // The O leads the page composer; the sidebar offers no second one.
      expect(
        screen.queryByRole('button', { name: /^(Open|Close) Composer$/ })
      ).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Focus Composer' })
      ).toBeVisible();
      expect(plate()).toBeNull();
      expect(allTextboxes()).toHaveLength(1);
      expect(screen.getByLabelText('Page composer')).toBeInTheDocument();
    }
  );

  it('library has exactly one composer once opened', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await openComposer(user);
    expect(allTextboxes()).toHaveLength(1);
  });

  it('an open floating composer yields to a page composer on navigation', async () => {
    const user = userEvent.setup();
    const view = render(<Shell />);
    await openComposer(user);
    nav.pathname = '/app/chat';
    view.rerender(<Shell />);
    expect(plate()).toBeNull();
    expect(allTextboxes()).toHaveLength(1);
    expect(screen.getByLabelText('Page composer')).toBeInTheDocument();
    // Back on library the composer stays closed until tapped.
    nav.pathname = '/app/library';
    view.rerender(<Shell />);
    expect(plate()).toBeNull();
    expect(composerBox()).toBeNull();
  });
});

describe('playback while the composer is open', () => {
  it('compacts an open, empty, unfocused composer into the O when play starts', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    await openComposer(user);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    playTrack();
    await waitFor(() => expect(plate()).toBeNull());
    expect(
      screen.getByRole('button', { name: 'Pause Midnight Drive' })
    ).toBeVisible();
  });

  it('keeps a typed draft, its focus and its caret when playback starts', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    const textarea = box.querySelector('textarea') as HTMLTextAreaElement;
    await user.type(textarea, 'new single idea');
    textarea.setSelectionRange(4, 4);

    playTrack();

    // Only the mark left: the O is now the player.
    expect(
      await screen.findByRole('button', { name: 'Pause Midnight Drive' })
    ).toBeVisible();
    expect(plate()).not.toBeNull();
    expect(textarea).toBeInTheDocument();
    expect(textarea).toHaveValue('new single idea');
    expect(textarea).toHaveFocus();
    expect(textarea.selectionStart).toBe(4);
    expect(allTextboxes()).toHaveLength(1);

    // Pausing and auto-advance do not touch it either.
    setPlayback({ isPlaying: false, playbackStatus: 'paused' });
    playTrack('track-2', 'Second Wind');
    expect(textarea).toHaveValue('new single idea');
    expect(textarea).toHaveFocus();
  });

  it('keeps an empty but focused composer where it is', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    const box = await openComposer(user);
    const textarea = box.querySelector('textarea') as HTMLTextAreaElement;
    await waitFor(() => expect(textarea).toHaveFocus());
    playTrack();
    await screen.findByRole('button', { name: 'Pause Midnight Drive' });
    expect(plate()).not.toBeNull();
    expect(textarea).toHaveFocus();
  });
});

describe('Attend', () => {
  const glyph = () => document.querySelector('.sidebar-o-glyph');

  it('leans the O for a pointer open', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    expect(glyph()).not.toHaveAttribute('data-attending');
    await user.click(screen.getByRole('button', { name: 'Open Composer' }));
    expect(glyph()).toHaveAttribute('data-attending', 'true');
  });

  it('never leans for a keyboard open', async () => {
    render(<Shell />);
    // A keyboard activation reaches the click handler with detail 0.
    fireEvent.click(screen.getByRole('button', { name: 'Open Composer' }), {
      detail: 0,
    });
    await waitFor(() => expect(plate()).not.toBeNull());
    expect(glyph()).not.toHaveAttribute('data-attending');
  });
});
