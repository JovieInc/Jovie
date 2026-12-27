import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { DEMO_PROFILE_ID } from '@/lib/demo-personas';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_NOTIFICATIONS,
} from '../profile-story-fixture';
import { ProfileInlineNotificationsCTA } from './ProfileInlineNotificationsCTA';

const meta: Meta<typeof ProfileInlineNotificationsCTA> = {
  title: 'Profile/ProfileInlineNotificationsCTA',
  component: ProfileInlineNotificationsCTA,
  parameters: {
    layout: 'centered',
  },
  args: {
    artist: {
      ...PROFILE_STORY_ARTIST,
      name: 'Ivo Lindqvist',
      handle: 'ivo',
      image_url: undefined,
      id: DEMO_PROFILE_ID,
    },
    variant: 'button',
  },
  decorators: [
    (Story, { parameters }) => (
      <ProfileNotificationsContext.Provider
        value={{
          ...PROFILE_STORY_NOTIFICATIONS,
          hydrationStatus: parameters.hydrationStatus ?? 'done',
        }}
      >
        <div className='w-64' dir={parameters.direction}>
          <Story />
        </div>
      </ProfileNotificationsContext.Provider>
    ),
  ],
};

export default meta;

type Story = StoryObj<typeof ProfileInlineNotificationsCTA>;

export const Default: Story = {};

export const Loading: Story = {
  args: { presentation: 'inline' },
  parameters: { hydrationStatus: 'checking' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Loading subscription form')
    ).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { presentation: 'inline', availableContent: [] },
  play: async ({ canvasElement }) => {
    const input = await within(canvasElement).findByRole('textbox', {
      name: 'Your email',
    });
    await expect(input).toHaveValue('');
  },
};

export const Partial: Story = {
  args: { presentation: 'inline', availableContent: ['newMusic'] },
};

export const Error: Story = {
  args: { presentation: 'inline' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Get Alerts' })
    );
    await expect(await canvas.findByRole('alert')).toBeVisible();
  },
};

export const Offline: Story = {
  args: { presentation: 'inline' },
  beforeEach: ({ parameters }) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (String(input) === '/api/notifications/subscribe') {
        if (parameters.denied)
          return Response.json({ success: false }, { status: 403 });
        throw new TypeError('Failed to fetch');
      }
      return originalFetch(input, init);
    };
    return () => {
      globalThis.fetch = originalFetch;
    };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByRole('textbox', { name: 'Your email' }),
      'fan@example.com'
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Get Alerts' }));
    await expect(
      await canvas.findByText(
        'We couldn’t send the email',
        {},
        { timeout: 5000 }
      )
    ).toBeVisible();
  },
};
export const PermissionDenied: Story = {
  ...Offline,
  parameters: { denied: true },
};

export const LongContent: Story = {
  args: {
    triggerLabel:
      'Get alerts about new music, tour dates, and merchandise from this artist',
  },
};

export const RtlOverflow: Story = {
  args: {
    triggerLabel:
      'احصل على تنبيهات حول الموسيقى الجديدة ومواعيد الحفلات والمنتجات من هذا الفنان',
  },
  parameters: { direction: 'rtl' },
};
