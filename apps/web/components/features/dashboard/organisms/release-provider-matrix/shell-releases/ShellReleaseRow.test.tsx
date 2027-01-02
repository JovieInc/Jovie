import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentPropsWithoutRef, forwardRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const toggleTrack = vi.fn().mockResolvedValue(undefined);
const playback = vi.hoisted(() => ({
  state: {
    activeTrackId: null as string | null,
    isPlaying: false,
    playbackStatus: 'idle' as const,
  },
}));

vi.mock('next/link', () => ({
  default: forwardRef<
    HTMLAnchorElement,
    ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch, ...props }, ref) {
    return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
  }),
}));

vi.mock('@/components/organisms/release-sidebar/useTrackAudioPlayer', () => ({
  useTrackAudioPlayer: () => ({
    playbackState: playback.state,
    toggleTrack,
    seek: vi.fn(),
    stop: vi.fn(),
    onError: vi.fn(() => () => undefined),
  }),
}));

const { ShellReleaseRow } = await import('./ShellReleaseRow');

const release: ReleaseViewModel = {
  profileId: 'p',
  id: 'r1',
  title: 'Lost in the Light',
  artistNames: ['Bahamas'],
  status: 'released',
  artworkUrl: 'https://x.invalid/a.jpg',
  slug: 'lost-in-the-light',
  smartLinkPath: '/lost-in-the-light',
  providers: [],
  releaseType: 'single',
  isExplicit: false,
  totalTracks: 1,
  previewUrl: 'https://x.invalid/preview.mp3',
};

describe('ShellReleaseRow', () => {
  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(
      <ul>
        <ShellReleaseRow
          release={{ ...release, visitorBlocker }}
          isSelected={false}
          onSelect={() => undefined}
        />
      </ul>
    );
    expect(screen.getByText(visitorBlocker.message)).toHaveAttribute(
      'href',
      visitorBlocker.href
    );
    expect(
      screen.queryByRole('button', {
        name: /copy (smart|track|tip|share) link/i,
      })
    ).toBeNull();
  });
  it('renders status as the quiet kit dot plus text, not a pill (JOV-17928)', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={{ ...release, status: 'scheduled' }}
          isSelected={false}
          onSelect={() => undefined}
        />
      </ul>
    );
    const cell = screen.getByText('Scheduled').closest('[data-status-cell]');
    expect(cell?.getAttribute('data-status-cell')).toBe('attention');
  });

  it('says nothing about status for a live release (JOV-17987)', () => {
    const { container } = render(
      <ul>
        <ShellReleaseRow
          release={release}
          isSelected={false}
          onSelect={() => undefined}
        />
      </ul>
    );
    expect(screen.queryByText('Live')).toBeNull();
    expect(container.querySelector('[data-status-cell]')).toBeNull();
  });

  it('toggles preview playback from the scrim button without selecting the row', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = render(
      <ul>
        <ShellReleaseRow
          release={release}
          isSelected={false}
          onSelect={onSelect}
        />
      </ul>
    );

    const play = screen.getByRole('button', { name: 'Play Lost in the Light' });
    expect(play.className).toContain('bg-ink-on-media/50');
    expect(play.className).toContain('text-on-media');
    expect(play.className).not.toContain('bg-black');
    await user.click(play);

    expect(toggleTrack).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('shows the pause label while the release is playing', async () => {
    playback.state = {
      activeTrackId: 'r1',
      isPlaying: true,
      playbackStatus: 'idle',
    };
    const { container } = render(
      <ul>
        <ShellReleaseRow
          release={release}
          isSelected
          onSelect={() => undefined}
        />
      </ul>
    );

    expect(
      screen.getByRole('button', { name: 'Pause Lost in the Light' })
    ).toHaveAttribute('aria-pressed', 'true');
    await expectNoA11yViolations(container);
    playback.state = {
      activeTrackId: null,
      isPlaying: false,
      playbackStatus: 'idle',
    };
  });

  it('keeps the shared overflow trigger from selecting the row', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { container } = render(
      <ul>
        <ShellReleaseRow
          release={{ ...release, previewUrl: null }}
          isSelected={false}
          onSelect={onSelect}
          actionMenuItems={[{ id: 'copy', label: 'Copy link' }]}
        />
      </ul>
    );

    // TableRowOverflowTrigger (DRI-22) — same ⋯ chrome as other entity tables.
    const trigger = screen.getByRole('button', {
      name: 'Release actions for Lost in the Light',
    });
    expect(trigger.querySelector('svg')).not.toBeNull();
    await user.click(trigger);
    expect(
      await screen.findByRole('menuitem', { name: /Copy link/ })
    ).toBeInTheDocument();

    expect(onSelect).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
});

describe('ShellReleaseRow optical fixes (JOV-12568)', () => {
  it('keeps 28px circle actions, 14px glyphs and an ellipsised title', () => {
    const source = readFileSync(
      resolve(__dirname, './ShellReleaseRow.tsx'),
      'utf8'
    );

    expect(source).toContain(
      "'shrink-0 h-7 w-7 rounded-full grid place-items-center"
    );
    expect(source).toMatch(/<Clock\s+className='h-3\.5 w-3\.5'/);
    expect(source).toContain("<Lock className='h-3.5 w-3.5'");
    expect(source).toContain("<ExternalLink className='h-3.5 w-3.5'");
    expect(source).not.toContain('DspAvatarStack');
    expect(source).toContain('<PlayIcon');
    expect(source).toContain(
      "<span className='min-w-0 truncate'>{release.title}</span>"
    );
    expect(source).not.toContain('h-7 w-7 rounded-md');
    expect(source).not.toContain("className='h-3 w-3'");
    expect(source).not.toContain('translate-x-px');
  });
});

describe('ShellReleaseRow title priority', () => {
  it('keeps sync status outside the clipped title and kind line', () => {
    const title = 'Glass Coast (Harbour Lights Remix)';
    render(
      <ul>
        <ShellReleaseRow
          release={{ ...release, title }}
          syncStatus='refreshing'
          isSelected={false}
          onSelect={vi.fn()}
        />
      </ul>
    );
    const line = screen.getByTestId('shell-release-subtitle').parentElement;
    expect(line).toHaveClass('overflow-clip');
    expect(line).toContainElement(screen.getByText(title));
    expect(screen.getByText(title).parentElement).toHaveClass('max-w-full');
    expect(line).not.toContainElement(screen.getByText('Syncing…'));
  });

  it('labels a scheduled smart link as not public yet', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={release}
          smartLinkLockReason='scheduled'
          isSelected={false}
          onSelect={vi.fn()}
        />
      </ul>
    );

    expect(
      screen.getByRole('img', {
        name: `Smart link not public yet for ${release.title}`,
      })
    ).toHaveAttribute('title', 'Smart link not public yet');
    expect(
      screen.queryByRole('link', {
        name: `Open smart link for ${release.title}`,
      })
    ).not.toBeInTheDocument();
  });

  it('hides meta columns by list container width so the title keeps its room', () => {
    render(
      <ul>
        <ShellReleaseRow
          release={{ ...release, releaseDate: '2024-05-10' }}
          isSelected={false}
          onSelect={vi.fn()}
        />
      </ul>
    );
    const row = screen.getByRole('listitem', { name: release.title });
    expect(
      row.querySelector('.truncate span')?.closest('[title]')
    ).toHaveAttribute('title', release.title);
    const credit = screen.getByTestId('shell-release-subtitle');
    expect(credit).toHaveAttribute('title', credit.textContent);
    const smartLink = screen.getByRole('link', {
      name: `Open smart link for ${release.title}`,
    });
    expect(smartLink).not.toHaveClass('opacity-0');
    expect(smartLink).toHaveClass(
      'pointer-fine:opacity-0',
      'focus-visible:opacity-100'
    );
    const metaColumns = [
      ...row.querySelectorAll<HTMLElement>('div.hidden.shrink-0'),
    ];
    expect(
      metaColumns.map(column => column.className.match(/@\w+:/)?.[0])
    ).toEqual(['@lg:', '@2xl:', '@3xl:']);
    for (const column of metaColumns) {
      expect(column.className).not.toMatch(/(^|\s)(md|lg|xl):/);
      expect(column).toHaveClass('items-center');
    }
  });
});

describe('ShellReleaseRow Pen geometry (40px rows, fixed art slot)', () => {
  it('renders 40px rows, with art in one fixed square slot', async () => {
    const { SHELL_RELEASE_ART_SLOT_PX } = await import(
      './shell-release-row-tokens'
    );
    render(
      <ul>
        <ShellReleaseRow
          release={release}
          isSelected={false}
          onSelect={vi.fn()}
        />
      </ul>
    );
    const row = screen.getByRole('listitem', { name: release.title });
    // The canonical mode owns the 40px row. The art retains its 32px slot.
    expect(SHELL_RELEASE_ART_SLOT_PX).toBe(8 * 4);
    expect(row).toHaveClass('system-b-table-row-height');
    expect(row).toHaveClass('max-sm:h-(--phone-list-row-height)!');
    expect(row).toHaveStyle('--table-row-height: 40px');
    expect(row.className).not.toMatch(/(^|\s)h-8(\s|$)/);

    const slot = row.querySelector<HTMLElement>(
      '[data-shell-release-art-slot]'
    );
    expect(slot?.className).toMatch(/(^|\s)h-8 w-8 shrink-0(\s|$)/);
    // Art (or its fallback tile) fills the slot exactly, never smaller or larger.
    const art = slot?.querySelector<HTMLElement>('[data-artwork-state]');
    expect(art?.style.width).toBe(`${SHELL_RELEASE_ART_SLOT_PX}px`);
    expect(art?.style.height).toBe(`${SHELL_RELEASE_ART_SLOT_PX}px`);
    expect(art?.querySelector('canvas')).toBeInTheDocument();
    expect(art?.querySelector('img')).toHaveAttribute(
      'src',
      release.artworkUrl
    );
  });
});
