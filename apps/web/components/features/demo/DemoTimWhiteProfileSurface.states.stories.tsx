import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DemoTimWhiteProfileSurface } from './DemoTimWhiteProfileSurface';

const meta = {
  title: 'Features/Demo/DemoTimWhiteProfileSurface/States',
  component: DemoTimWhiteProfileSurface,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof DemoTimWhiteProfileSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

const withState = (state: string) => ({
  nextjs: { navigation: { pathname: '/demo/tim-white', query: { state } } },
});

/** Empty: a showcase section with no events to list. */
export const EmptyEvents: Story = {
  parameters: withState('events-empty'),
};

/** Error: the OTP step reports a rejected code. */
export const ErrorOtpRejected: Story = {
  parameters: withState('subscribe-otp-error'),
};

/** Partial: the listen slot falls back when the preview is unavailable. */
export const PartialListenFallback: Story = {
  parameters: withState('listen-fallback'),
};

/** Long content: the full catalog section with many rows. */
export const LongContentCatalog: Story = {
  parameters: withState('catalog'),
};

/** Rtl: the demo surface mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  parameters: withState('mock-home'),
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};
