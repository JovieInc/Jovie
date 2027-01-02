import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { ProfilePrimaryTab } from './contracts';
import { BottomTabBar } from './nav/BottomTabBar';
import {
  getProfileContentTabs,
  type ProfileContentTab,
} from './nav/visible-profile-tabs';
import { HOME_LIT_MAX_SCROLL_PX, ProfileTabPanes } from './ProfileTabPanes';

vi.mock('@/lib/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

function Harness({
  initialTab = 'profile',
  outerScrollOnHome = false,
  tabs = ['listen', 'tour', 'about'],
  onTabChange = () => {},
}: {
  readonly initialTab?: ProfilePrimaryTab;
  readonly outerScrollOnHome?: boolean;
  readonly tabs?: ProfileContentTab[];
  readonly onTabChange?: (tab: ProfilePrimaryTab) => void;
}) {
  const [tab, setTab] = useState<ProfilePrimaryTab>(initialTab);
  return (
    <div
      data-testid='scroll'
      style={{
        overflowY: outerScrollOnHome && tab === 'profile' ? 'visible' : 'auto',
      }}
    >
      <ProfileTabPanes
        tabs={tabs}
        footer={<span>Profile footer</span>}
        hasHome={tabs.includes('listen')}
        activeTab={tab}
        onTabChange={next => {
          onTabChange(next);
          setTab(next);
        }}
        renderTabBar={(lit, onSelect) => (
          <BottomTabBar
            activeTab={lit}
            hasHome={tabs.includes('listen')}
            hasMusic={tabs.includes('listen')}
            hasTourDates={tabs.includes('tour')}
            onTabSelect={onSelect}
          />
        )}
        renderPane={pane => <p>{pane} pane</p>}
      />
    </div>
  );
}

const lit = () =>
  screen
    .getAllByRole('button')
    .filter(button => button.getAttribute('aria-current') === 'page')
    .map(button => button.getAttribute('aria-label') ?? button.textContent);

function scrollTo(top: number) {
  const root = screen.getByTestId('scroll');
  act(() => {
    root.scrollTop = top;
    fireEvent.scroll(root);
    fireEvent(root, new Event('scrollend'));
  });
}

describe('ProfileTabPanes (JOV-17936)', () => {
  it('places the footer below the songs inside the scroll floor, outside the slide', () => {
    render(<Harness />);
    expect(screen.getByTestId('profile-tab-panes').lastElementChild).toBe(
      screen.getByText('Profile footer')
    );
  });
  it('lists the swipeable tabs without Home, skipping missing events and music', () => {
    expect(getProfileContentTabs({ hasTourDates: true })).toEqual([
      'listen',
      'tour',
      'about',
    ]);
    expect(getProfileContentTabs({ hasTourDates: false })).toEqual([
      'listen',
      'about',
    ]);
    expect(
      getProfileContentTabs({ hasTourDates: true, hasMusic: false })
    ).toEqual(['tour', 'about']);
  });

  it('lights Home only at the very top without a featured cover', async () => {
    const { container } = render(<Harness />);
    await expectNoA11yViolations(container);
    expect(lit()).toEqual(['Home']);
    scrollTo(HOME_LIT_MAX_SCROLL_PX + 4);
    expect(lit()).toEqual(['Music']);
    scrollTo(0);
    expect(lit()).toEqual(['Home']);
  });

  it('folds Music on the first tap after scrolling moves off the outer viewport', () => {
    render(
      <div className='profile-viewport' style={{ overflowY: 'auto' }}>
        <Harness outerScrollOnHome />
      </div>
    );
    const inner = screen.getByTestId('scroll');
    const track = screen.getByTestId('profile-tab-panes');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 491, 320, 456)
    );

    fireEvent.click(screen.getByRole('button', { name: 'Music' }));

    expect(inner.scrollTop).toBe(491);
    expect(inner.parentElement?.scrollTop).toBe(0);
    expect(lit()).toEqual(['Music']);
  });

  it('lights the next tab for a person without music', () => {
    render(<Harness initialTab='tour' tabs={['tour', 'about']} />);
    scrollTo(12);
    expect(lit()).toEqual(['Events']);
    scrollTo(0);
    expect(lit()).toEqual(['Events']);
  });

  it('taps and arrow keys move one tab and report it', () => {
    const onTabChange = vi.fn();
    render(<Harness onTabChange={onTabChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Events' }));
    expect(onTabChange).toHaveBeenLastCalledWith('tour');
    expect(screen.getByTestId('profile-tab-panes')).toHaveAttribute(
      'data-pane',
      'tour'
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Events' }), {
      key: 'ArrowRight',
    });
    expect(onTabChange).toHaveBeenLastCalledWith('about');
    expect(screen.getByRole('button', { name: 'About' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('button', { name: 'About' }), {
      key: 'ArrowRight',
    });
    expect(onTabChange).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(onTabChange).toHaveBeenLastCalledWith('profile');
    expect(lit()).toEqual(['Home']);
  });

  it('lights About when that is the only remaining pane', () => {
    render(<Harness initialTab='about' tabs={['about']} />);
    expect(lit()).toEqual(['About']);
    expect(screen.getByTestId('profile-tab-panes')).toHaveAttribute(
      'data-pane',
      'about'
    );
  });

  it('opens a tab link on that tab, with only it reachable', async () => {
    const { container } = render(<Harness initialTab='about' />);
    await expectNoA11yViolations(container);
    expect(lit()).toEqual(['About']);
    expect(screen.getByTestId('profile-tab-pane-about')).not.toHaveAttribute(
      'aria-hidden'
    );
    // Neighbours mount only while a drag or slide needs them.
    expect(screen.queryByTestId('profile-tab-pane-tour')).toBeNull();
  });
});
