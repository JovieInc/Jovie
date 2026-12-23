import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn } from 'storybook/test';
import { DesktopUpdateControl } from '@/components/organisms/desktop-update/DesktopUpdateControl';
import type { DesktopUpdateControlState } from '@/lib/desktop/desktop-update-control-state';
import {
  DockInstallCard,
  DockUpdateCard,
  DockWhatsNewCard,
} from './SidebarDockCards';

/** The update slot, filled with the desktop app's one update control. */
const control = (state: DesktopUpdateControlState) => (
  <DesktopUpdateControl
    state={state}
    onDownload={fn()}
    onRestart={fn()}
    onRetry={fn()}
  />
);

/** The cards at the width they get inside the open sidebar. */
const meta = {
  title: 'Shell/SidebarDockCards',
  component: DockUpdateCard,
  parameters: { layout: 'centered', themes: { themeOverride: 'dark' } },
  decorators: [
    Story => (
      <div className='flex w-56 flex-col gap-1 bg-sidebar px-3 py-3 text-primary-token'>
        <Story />
      </div>
    ),
  ],
  args: { children: control({ kind: 'available', version: '2' }) },
} satisfies Meta<typeof DockUpdateCard>;
export default meta;
type Story = StoryObj<typeof meta>;

const light = { themes: { themeOverride: 'light' } };

/** An available update offers the download. */
export const UpdateAvailable: Story = {};
/** A ready update has one action: restart. */
export const UpdateReady: Story = {
  args: { children: control({ kind: 'ready', version: '2' }) },
};
export const UpdateDownloading: Story = {
  args: {
    children: control({ kind: 'downloading', version: '2', percent: 42 }),
  },
};
export const UpdateFailed: Story = {
  args: {
    children: control({ kind: 'failed', retry: 'check', version: '2' }),
  },
};
/** Nothing to show yet: the slot keeps its 32px footprint. */
export const EmptyUpdateSlot: Story = { args: { children: null } };

export const WhatsNew: Story = {
  render: () => (
    <DockWhatsNewCard
      title='Your latest releases'
      onOpen={fn()}
      onDismiss={fn()}
    />
  ),
};

/** A long release title truncates to one line before its action. */
export const LongContentWhatsNew: Story = {
  render: () => (
    <DockWhatsNewCard
      title='Release pages now show every streaming service, presave countdowns and per-territory analytics'
      onOpen={fn()}
      onDismiss={fn()}
    />
  ),
};
/** A dismissable ready update. */
export const UpdateReadyDismissable: Story = {
  args: {
    children: control({ kind: 'ready', version: '2' }),
    onDismiss: fn(),
  },
};
export const Install: Story = {
  render: () => <DockInstallCard onInstall={fn()} onDismiss={fn()} />,
};
/** iOS has no install prompt: the line says how, and dismiss is the action. */
export const PartialInstallIOS: Story = {
  render: () => <DockInstallCard isIOS onInstall={fn()} onDismiss={fn()} />,
};
/** Every card stays one line on the sidebar surface: no fill, no border. */
export const OneLineOnSidebarSurface: Story = {
  render: () => (
    <DockWhatsNewCard
      title='Start from an old waitlist link'
      onOpen={fn()}
      onDismiss={fn()}
    />
  ),
  play: async ({ canvas }) => {
    const card = canvas.getByRole('region', { name: "What's New" });
    const style = getComputedStyle(card);
    await expect(style.backgroundImage).toBe('none');
    await expect(style.borderTopWidth).toBe('0px');
    await expect(card.getBoundingClientRect().height).toBeLessThanOrEqual(36);
    await expect(
      canvas.getByRole('link', { name: /Read update/ })
    ).toHaveAttribute('href', '/changelog');
  },
};
export const Stacked: Story = {
  render: args => (
    <>
      <DockUpdateCard {...args} />
      <DockWhatsNewCard
        title='Your latest releases'
        onOpen={fn()}
        onDismiss={fn()}
      />
    </>
  ),
};
export const Rtl: Story = {
  ...Stacked,
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};

export const UpdateAvailableLight: Story = {
  ...UpdateAvailable,
  parameters: light,
};
export const UpdateReadyLight: Story = { ...UpdateReady, parameters: light };
export const WhatsNewLight: Story = { ...WhatsNew, parameters: light };
export const StackedLight: Story = { ...Stacked, parameters: light };
