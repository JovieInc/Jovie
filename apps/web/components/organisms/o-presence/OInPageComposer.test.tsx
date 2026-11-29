import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { resetAudioChromeSnapshot } from '../audio-chrome-state';
import { resetGestureBudget } from './floating-composer';
import {
  playTrack,
  resetPlayback,
  setPlayback,
} from './o-presence.test-harness';

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () =>
  import('./o-presence.test-harness').then(mod => ({
    ...mod.playerModule(),
    resumePlaybackAfterInterruption: vi.fn(),
  }))
);
vi.mock('next/navigation', () => ({
  usePathname: () => '/app/chat',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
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
const { ChatInput } = await import('@/components/jovie/components/ChatInput');
const { OPresenceProvider } = await import('./OPresenceProvider');
const { PageComposerHost } = await import('./PageComposerHost');
await import('./OFloatingComposer');

const noFeed = vi.fn(async () => Response.json(null));

/** The real chat input, as the chat page renders it: a hosted page composer. */
function ChatPage({
  variant = 'hero',
}: {
  readonly variant?: 'hero' | 'compact';
}) {
  const [value, setValue] = useState('');
  return (
    <PageComposerHost>
      <ChatInput
        value={value}
        onChange={setValue}
        onSubmit={event => event?.preventDefault?.()}
        isLoading={false}
        isSubmitting={false}
        variant={variant}
        placeholder='Ask Jovie'
      />
    </PageComposerHost>
  );
}

function Shell({ onChat = true }: { readonly onChat?: boolean }) {
  return (
    <TooltipProvider>
      <OPresenceProvider>
        <SidebarDockBridge userId='one' collapsed={false} fetchImpl={noFeed} />
        {onChat ? <ChatPage /> : null}
      </OPresenceProvider>
    </TooltipProvider>
  );
}

const marks = () => [...document.querySelectorAll('[data-o-glyph]')];
const anchor = () => document.querySelector('[data-o-anchor="composer"]');
const composerBox = () =>
  screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;

beforeEach(() => {
  resetGestureBudget();
  resetPlayback();
  resetAudioChromeSnapshot();
  localStorage.clear();
});

describe('the O in the page composer (S3)', () => {
  it('leads the composer; the sidebar keeps only a ring that focuses it', async () => {
    const user = userEvent.setup();
    render(<Shell />);
    // One O, and it is in the composer anchor, not the sidebar.
    expect(marks()).toHaveLength(1);
    expect(marks()[0]?.closest('[data-o-anchor="composer"]')).toBe(anchor());
    expect(marks()[0]?.closest('[data-sidebar-o-presence]')).toBeNull();
    const ring = screen.getByRole('button', { name: 'Focus Composer' });
    expect(ring.closest('[data-sidebar-o-presence]')).not.toBeNull();
    expect(ring.querySelector('[data-o-glyph]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open Chat' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^(Open|Close) Composer$/ })
    ).toBeNull();

    await user.click(ring);
    expect(composerBox()).toHaveFocus();
  });

  it('reserves the anchor box and keeps it aria-hidden, so the O never shifts the textarea', () => {
    render(<Shell />);
    expect(anchor()).toHaveAttribute('aria-hidden', 'true');
    expect(anchor()).toHaveClass('size-7');
    expect(anchor()).not.toHaveAttribute('data-o-vacant');
  });

  it('cross-fades with navigation: leaving chat returns the O to the sidebar, with no travel', () => {
    const view = render(<Shell />);
    expect(marks()).toHaveLength(1);
    view.rerender(<Shell onChat={false} />);
    expect(anchor()).toBeNull();
    expect(marks()).toHaveLength(1);
    expect(marks()[0]?.closest('[data-sidebar-o-presence]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Open Composer' })).toBeVisible();
    view.rerender(<Shell />);
    expect(marks()).toHaveLength(1);
    expect(marks()[0]?.closest('[data-o-anchor="composer"]')).toBe(anchor());
    // No ghost, no travel: nothing is positioned fixed by the O.
    expect(document.querySelector('[data-o-ghost]')).toBeNull();
  });

  it('fades by opacity only, on the motion tokens', () => {
    const css = readFileSync(
      resolve(
        process.cwd(),
        'components/jovie/components/ChatInputLeadingSlot.css'
      ),
      'utf8'
      // The arrival fade only; Breath (below it) is scale and has its own test.
    ).split('.chat-input-o-glyph[data-breathing')[0] as string;
    const properties = [...css.matchAll(/^\s+([a-z-]+):/gm)].map(m => m[1]);
    expect(properties).not.toContain('transform');
    expect(css).toContain('var(--duration-normal)');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('is one O and one composer in every state, never two', async () => {
    render(<Shell />);
    const oneOfEach = () => {
      expect(screen.getAllByRole('textbox')).toHaveLength(1);
      expect(
        document.querySelectorAll('[data-o-anchor]').length
      ).toBeLessThanOrEqual(1);
    };
    oneOfEach();
    expect(marks()).toHaveLength(1);

    // A second composer claiming the page never earns a second O.
    // (and the floating composer cannot open beside the page one)
    expect(screen.queryByRole('button', { name: 'Open Composer' })).toBeNull();
    oneOfEach();

    // Audio starts: the mark leaves the composer and becomes the player.
    playTrack();
    await screen.findByRole('button', { name: 'Pause Midnight Drive' });
    expect(marks()).toHaveLength(0);
    expect(anchor()).toHaveAttribute('data-o-vacant', 'true');
    oneOfEach();

    // Playback ends: the mark comes back to the composer.
    setPlayback({ activeTrackId: null, trackTitle: null, isPlaying: false });
    await waitFor(() => expect(marks()).toHaveLength(1));
    expect(marks()[0]?.closest('[data-o-anchor="composer"]')).toBe(anchor());
    oneOfEach();
  });

  it('two hosted composers share one O', () => {
    render(
      <TooltipProvider>
        <OPresenceProvider>
          <ChatPage />
          <ChatPage variant='compact' />
        </OPresenceProvider>
      </TooltipProvider>
    );
    expect(marks()).toHaveLength(1);
  });

  it('draws no anchor outside a page composer (a bare chat input)', () => {
    render(
      <TooltipProvider>
        <OPresenceProvider>
          <ChatInput
            value=''
            onChange={() => {}}
            onSubmit={() => {}}
            isLoading={false}
            isSubmitting={false}
            variant='compact'
          />
        </OPresenceProvider>
      </TooltipProvider>
    );
    expect(anchor()).toBeNull();
    expect(marks()).toHaveLength(0);
    // And it is not a page composer: the O stays in the sidebar.
  });
});

describe('typing is never interrupted when audio starts', () => {
  it.each(['hero', 'compact'] as const)(
    'keeps the %s composer element, draft, focus and caret',
    async variant => {
      const user = userEvent.setup();
      render(
        <TooltipProvider>
          <OPresenceProvider>
            <SidebarDockBridge
              userId='one'
              collapsed={false}
              fetchImpl={noFeed}
            />
            <ChatPage variant={variant} />
          </OPresenceProvider>
        </TooltipProvider>
      );
      const textarea = composerBox();
      await user.click(textarea);
      await user.type(textarea, 'new single idea');
      textarea.setSelectionRange(4, 9);
      const marksBefore = marks().length;
      expect(marksBefore).toBe(1);

      act(() => playTrack());
      await screen.findByRole('button', { name: 'Pause Midnight Drive' });

      // Only the mark left. The textarea is the same node with the same state.
      expect(marks()).toHaveLength(0);
      expect(composerBox()).toBe(textarea);
      expect(textarea).toHaveValue('new single idea');
      expect(textarea).toHaveFocus();
      expect(textarea.selectionStart).toBe(4);
      expect(textarea.selectionEnd).toBe(9);

      // Pause, auto-advance and stop leave it alone too.
      setPlayback({ isPlaying: false, playbackStatus: 'paused' });
      act(() => playTrack('track-2', 'Second Wind'));
      expect(composerBox()).toBe(textarea);
      expect(textarea).toHaveFocus();
      expect(textarea.selectionStart).toBe(4);
    }
  );
});

describe('ChatInput stays inside its size baseline', () => {
  it('is at or under its baseline line count on main', () => {
    const root = resolve(process.cwd(), '../..');
    const baseline = JSON.parse(
      readFileSync(
        resolve(root, 'scripts/company-guards/size-baseline.json'),
        'utf8'
      )
    ) as Record<string, number> & { files?: Record<string, number> };
    const path = 'apps/web/components/jovie/components/ChatInput.tsx';
    const limit = baseline[path] ?? baseline.files?.[path];
    expect(limit).toBeTypeOf('number');
    const lines =
      readFileSync(resolve(root, path), 'utf8').split('\n').length - 1;
    expect(lines).toBeLessThanOrEqual(1464);
    expect(lines).toBeLessThanOrEqual(limit as number);
  });

  it('keeps the O anchor in ChatInputLeadingSlot, not in ChatInput', () => {
    const root = resolve(process.cwd(), '../..');
    const input = readFileSync(
      resolve(root, 'apps/web/components/jovie/components/ChatInput.tsx'),
      'utf8'
    );
    expect(input).toContain('ChatInputLeadingSlot');
    expect(input).not.toContain('data-o-anchor');
    expect(input).not.toContain('useOPresence');
  });
});
