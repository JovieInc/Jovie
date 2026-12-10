import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTEN_COOKIE } from '@/constants/app';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PROFILE_STORY_ARTIST } from '../profile-story-fixture';

const mocks = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));
vi.mock('@/lib/analytics', () => ({ track: mocks.track }));
vi.mock('@/lib/deep-links', () => ({
  getDSPDeepLinkConfig: () => null,
  openDeepLink: vi.fn(),
}));

import { ListenView } from './ListenView';
import {
  LISTEN_VIEW_DSPS,
  LISTEN_VIEW_MANY_DSPS,
} from './listen-view-state-fixtures';

describe('ListenView', () => {
  beforeEach(() => mocks.track.mockReset());

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(LISTEN_COOKIE);
    document.cookie = `${LISTEN_COOKIE}=; path=/; max-age=0`;
  });

  it('opens a service, remembers it and tracks the listen click', async () => {
    const user = userEvent.setup();
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    const { container } = render(
      <ListenView artist={PROFILE_STORY_ARTIST} dsps={LISTEN_VIEW_DSPS} />
    );

    const listbox = screen.getByRole('listbox', {
      name: 'Streaming services',
    });
    expect(within(listbox).getAllByRole('option')).toHaveLength(2);
    await expectNoA11yViolations(container);

    await user.click(
      screen.getByRole('button', { name: 'Listen with Spotify' })
    );
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        LISTEN_VIEW_DSPS.find(dsp => dsp.key === 'spotify')?.url,
        '_blank',
        'noopener,noreferrer'
      )
    );
    expect(mocks.track).toHaveBeenCalledWith(
      'listen_click',
      expect.objectContaining({
        handle: PROFILE_STORY_ARTIST.handle,
        platform: 'spotify',
      })
    );
    expect(localStorage.getItem(LISTEN_COOKIE)).toBe('spotify');
  });

  it('shows the empty note when the profile has no streaming links', async () => {
    const { container } = render(
      <ListenView artist={PROFILE_STORY_ARTIST} dsps={[]} />
    );

    expect(
      screen.getByText("Streaming links aren't available for this profile yet.")
    ).toBeVisible();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('lists every service and stays axe-clean in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ListenView
          artist={PROFILE_STORY_ARTIST}
          dsps={LISTEN_VIEW_MANY_DSPS}
          enableDynamicEngagement
        />
      </div>
    );

    const listbox = screen.getByRole('listbox', { name: 'Streaming services' });
    const visited = new Set<string>();
    for (let i = 0; i < LISTEN_VIEW_MANY_DSPS.length; i++) {
      const option = within(listbox).getByRole('option', { selected: true });
      expect(option).toHaveAttribute('aria-posinset', String(i + 1));
      expect(option).toHaveAttribute(
        'aria-setsize',
        String(LISTEN_VIEW_MANY_DSPS.length)
      );
      visited.add(option.textContent ?? '');
      fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    }
    expect(visited).toEqual(
      new Set(LISTEN_VIEW_MANY_DSPS.map(dsp => dsp.name))
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(LISTEN_VIEW_MANY_DSPS.length).toBeGreaterThan(4);
    await expectNoA11yViolations(container);
  });
});
