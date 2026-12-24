import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import type { ProfilePrimaryTab } from './contracts';
import { BottomTabBar } from './nav/BottomTabBar';
import type { ProfileContentTab } from './nav/visible-profile-tabs';
import { ProfileTabPanes } from './ProfileTabPanes';

const PANE_COPY: Partial<Record<ProfilePrimaryTab, string>> = {
  listen: 'Music',
  tour: 'Events',
  about: 'About',
};

const ROWS = Array.from({ length: 12 }, (_, index) => index + 1);

function PanesDemo({ tabs }: { readonly tabs: ProfileContentTab[] }) {
  const [tab, setTab] = useState<ProfilePrimaryTab>('profile');
  return (
    <div
      className='h-svh overflow-y-auto overflow-x-clip bg-base px-(--page-pad)'
      data-testid='profile-content-scroll'
    >
      <ProfileTabPanes
        tabs={tabs}
        activeTab={tab}
        onTabChange={setTab}
        renderTabBar={(lit, onSelect) => (
          <BottomTabBar
            activeTab={lit}
            hasTourDates={tabs.includes('tour')}
            onTabSelect={onSelect}
          />
        )}
        renderPane={pane => (
          <div className='space-y-3 py-4'>
            {ROWS.map(row => (
              <p
                key={row}
                className='rounded-lg bg-surface-1 p-4 text-sm text-secondary-token'
              >
                {PANE_COPY[pane]} row {row}
              </p>
            ))}
          </div>
        )}
      />
    </div>
  );
}

const meta: Meta<typeof PanesDemo> = {
  title: 'Profile/ProfileTabPanes',
  component: PanesDemo,
  parameters: {
    layout: 'fullscreen',
    viewport: { defaultViewport: 'mobile2' },
    // Internal TabBarSlot prop, derived from scroll and the active pane.
    jovie: { uncoveredProps: ['litTab'] },
  },
  args: { tabs: ['listen', 'tour', 'about'] },
};

export default meta;

type Story = StoryObj<typeof PanesDemo>;

export const ThreeTabs: Story = {};

export const NoEvents: Story = {
  args: { tabs: ['listen', 'about'] },
};

export const EmptyAboutOnly: Story = {
  args: { tabs: ['about'] },
};
