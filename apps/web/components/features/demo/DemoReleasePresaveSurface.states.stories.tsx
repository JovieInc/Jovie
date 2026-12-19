import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { DemoReleasePresaveSurface } from './DemoReleasePresaveSurface';

/** Rendered states of the Deep End smart link demo. */
const meta = {
  title: 'Features/Demo/DemoReleasePresaveSurface/States',
  component: DemoReleasePresaveSurface,
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
} satisfies Meta<typeof DemoReleasePresaveSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

function RtlDecorator(Story: () => React.JSX.Element) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

/** The hero, badge and provider picker mirror without overflow. */
export const RtlSmartLink: Story = {
  decorators: [RtlDecorator],
};

export const SoundCloudSelected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('option', { name: 'SoundCloud' }));
    await expect(
      await canvas.findByRole('link', { name: 'Stream Now with SoundCloud' })
    ).toHaveAttribute(
      'href',
      'https://soundcloud.com/blackholerecordings/cosmic-gate-tim-white-the-deep-end-asot799'
    );
  },
};
