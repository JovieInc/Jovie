import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseCreditsDialog } from './ReleaseCreditsDialog';

/**
 * Rendered states of the release credits dialog. The default stories live in
 * ReleaseCreditsDialog.stories.tsx.
 */
const CanvasFrame: Decorator = function CanvasFrame(Story) {
  return (
    <div className='bg-page p-6'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-6'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Release/ReleaseCreditsDialog/States',
  component: ReleaseCreditsDialog,
  parameters: { layout: 'centered', backgrounds: { default: 'dark' } },
  args: {
    credits: [
      {
        role: 'producer',
        label: 'Producer',
        entries: [
          {
            artistId: 'ada',
            name: 'Ada Lovelace',
            handle: 'ada',
            role: 'producer',
            position: 1,
          },
        ],
      },
    ],
  },
  decorators: [CanvasFrame],
} satisfies Meta<typeof ReleaseCreditsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long credit lists and long names scroll inside the same dialog body. */
export const LongContentCredits: Story = {
  args: {
    credits: [
      {
        role: 'producer',
        label: 'Producer, engineer and mix',
        entries: Array.from({ length: 14 }, (_, index) => ({
          artistId: `artist-${index}`,
          name:
            index % 2 === 0
              ? 'The Midnight Society Of After-Hours Romantic Producers'
              : `Artist ${index}`,
          handle: index % 3 === 0 ? `artist-${index}` : null,
          role: 'producer' as const,
          position: index + 1,
        })),
      },
    ],
  },
};

/** Permission: credits that are not published render no trigger at all. */
export const PermissionNoCredits: Story = {
  args: { credits: [] },
};

/** Right-to-left layout mirrors the credit groups. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
