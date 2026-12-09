import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OnboardingExperienceShell } from './OnboardingExperienceShell';

const meta = {
  title: 'Onboarding/ExperienceShell/States',
  component: OnboardingExperienceShell,
  parameters: { layout: 'fullscreen' },
  args: { mode: 'standalone' },
} satisfies Meta<typeof OnboardingExperienceShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: only the required stage content, every optional frame slot empty. */
export const PartialContentOnly: Story = {
  args: {
    children: (
      <div className='p-8'>
        <h1 className='text-2xl font-semibold text-primary-token'>
          Claim your handle
        </h1>
        <p className='mt-2 text-sm text-secondary-token'>
          No sidebar, top bar, side panel or footer is supplied.
        </p>
      </div>
    ),
  },
};

/** Rtl: the frame mirrors its content under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    children: (
      <div className='p-8'>
        <h1 className='text-2xl font-semibold text-primary-token'>احجز اسمك</h1>
        <p className='mt-2 text-sm text-secondary-token'>
          هذا هو الرابط الوحيد الذي تحتاجه لمشاركة موسيقاك.
        </p>
      </div>
    ),
  },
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
