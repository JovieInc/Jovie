import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { clearConsentState } from '@/lib/tracking/consent';
import { ConsentBanner } from './ConsentBanner';

/**
 * Rendered states of the pixel-consent banner. The default stories live in
 * ConsentBanner.stories.tsx. The banner only renders while consent is
 * undecided, so each state resets the stored decision first.
 */
const UndecidedFrame: Decorator = function UndecidedFrame(Story) {
  clearConsentState();
  return (
    <div className='min-h-40 bg-page'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  clearConsentState();
  return (
    <div dir='rtl' lang='ar' className='min-h-40 bg-page'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Tracking/ConsentBanner/States',
  component: ConsentBanner,
  parameters: { layout: 'fullscreen' },
  decorators: [UndecidedFrame],
} satisfies Meta<typeof ConsentBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Consent already decided: the banner renders nothing. */
export const EmptyDecided: Story = {
  render: () => (
    <div className='p-6 text-sm text-secondary-token'>
      Consent already decided, so the banner renders nothing on this page.
    </div>
  ),
};

/** The undecided banner with long surrounding page copy. */
export const LongContentPage: Story = {
  render: () => (
    <div className='min-h-60 space-y-3 p-6'>
      <p className='max-w-prose text-sm text-secondary-token'>
        We use cookies to understand how you use this page and improve your
        experience. Declining keeps Jovie working exactly as it does today —
        only measurement stops. You can change this at any time from the privacy
        page.
      </p>
      <ConsentBanner />
    </div>
  ),
};

/** Right-to-left layout mirrors the banner actions. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
