import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseDraftCopies, ReleaseDraftProvider } from './ReleaseDraftCopies';

const meta = {
  title: 'App/Library/Release drafts',
  component: ReleaseDraftCopies,
  args: { releaseId: 'cinder-fog' },
  decorators: [
    Story => (
      <div className='w-full max-w-sm bg-base'>
        <ReleaseDraftProvider
          drafts={{
            'cinder-fog': [
              {
                platform: 'Instagram',
                body: 'Cinder Fog is out now. Which track should we play first?',
                reason: 'Copy this draft to post it yourself.',
              },
              {
                platform: 'SMS',
                body: 'Listen to Cinder Fog at https://example.com/cinder-fog',
                reason: 'No fans have agreed to get texts yet.',
              },
            ],
            'glass-harbor': [
              {
                platform: 'SMS',
                body: 'Glass Harbor is here. Listen at https://example.com/glass-harbor',
                reason: "We couldn't count the fans who agreed to get texts.",
              },
            ],
          }}
        >
          <Story />
        </ReleaseDraftProvider>
      </div>
    ),
  ],
} satisfies Meta<typeof ReleaseDraftCopies>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ManualCopies: Story = {};
export const UnknownAudience: Story = { args: { releaseId: 'glass-harbor' } };
