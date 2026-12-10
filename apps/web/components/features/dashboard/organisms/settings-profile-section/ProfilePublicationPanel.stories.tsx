import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { ProfilePublicationPanel } from './ProfilePublicationPanel';

const meta = {
  title: 'Dashboard/Organisms/ProfilePublicationPanel',
  component: ProfilePublicationPanel,
  parameters: { layout: 'padded' },
  args: {
    profileId: '19b41cb7-0593-41b4-8377-dd504abbe688',
    username: 'avery-stone',
    isPublic: false,
  },
  decorators: [
    Story => (
      <div className='mx-auto w-full max-w-(--app-shell-content-max-form)'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfilePublicationPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Private: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Publish Profile' })
    ).toBeVisible();
  },
};

export const Published: Story = {
  args: { isPublic: true },
  beforeEach: () => {
    const fixture = window as Window & {
      __jovieApiMock?: (request: { url: URL }) => Response | undefined;
    };
    const previous = fixture.__jovieApiMock;
    fixture.__jovieApiMock = request =>
      request.url.pathname === '/api/profile-publication'
        ? Response.json({ published: true })
        : previous?.(request);
    return () => {
      fixture.__jovieApiMock = previous;
    };
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('link', {
        name: 'Open Public Profile',
      })
    ).toHaveAttribute('href', '/avery-stone');
    await expect(
      within(canvasElement).getByRole('button', { name: 'Copy Profile Link' })
    ).toBeVisible();
    await expect(
      within(canvasElement).getByRole('button', { name: 'Withdraw Profile' })
    ).toBeVisible();
  },
};
